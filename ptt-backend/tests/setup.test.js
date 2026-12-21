const http = require('node:http');
const { once } = require('node:events');
const { normalize, importSnippet } = require('../setup/fields');
const createSetupServer = require('../setup/server');

const firebase = { apiKey: 'fictional-classroom-browser-id', appId: '1:123456789:web:abcdef123456', projectId: 'demo-classroom' };
const config = { firebase, mode: 'local', lecturers: '  Lee@UM.EDU.MY , lee@um.edu.my\n guest@gmail.com' };
const expected = {
  firebase: { ...firebase, authDomain: 'demo-classroom.firebaseapp.com' },
  mode: 'local', host: 'localhost', lecturers: ['lee@um.edu.my', 'guest@gmail.com'],
};

describe('classroom settings', () => {
  test('normalizes and deduplicates lecturers and supplies the default web domain', () => {
    expect(normalize(config)).toEqual(expected);
    expect(normalize(expected)).toEqual(expected);
    expect(normalize({ ...config, host: 'other.example.org' }).host).toBe('localhost');
  });
  test('accepts only public web fields from JSON or an SDK snippet without evaluating code', () => {
    expect(importSnippet(JSON.stringify(firebase))).toEqual(expected.firebase);
    const snippet = `const firebaseConfig = {
      apiKey: '${firebase.apiKey}', projectId: "demo-classroom", appId: "${firebase.appId}",
      authDomain: "login.example.edu", storageBucket: "unused"
    }; throw new Error("Never execute this.");`;
    expect(importSnippet(snippet)).toEqual({ ...firebase, authDomain: 'login.example.edu' });
    expect(() => importSnippet(JSON.stringify({ ...firebase, type: 'service_account' }))).toThrow();
    expect(() => importSnippet(JSON.stringify({ ...firebase, private_key: 'fictional' }))).toThrow();
    expect(() => importSnippet(snippet + '\n' + snippet)).toThrow();
  });
  test.each([
    { lecturers: [] }, { lecturers: 'a@siswa.um.edu.my' }, { lecturers: 'lee@gmail.com.invalid' },
    { lecturers: 'a..b@um.edu.my' }, { lecturers: 'bad host@um.edu.my' }, { lecturers: [{ fake: true }] },
    { mode: 'public' }, { mode: 'network', host: 'https://example.edu' },
    { mode: 'network', host: '127.0.0.1' }, { mode: 'network', host: '10.2.0.999' },
    { mode: 'network', host: 'localhost' }, { mode: 'network', host: 'class.local:123' },
    { firebase: { ...firebase, apiKey: 'too-short' } }, { firebase: { ...firebase, projectId: 'x' } },
    { firebase: { ...firebase, appId: '1:222:android:abc' } }, { firebase: { ...firebase, authDomain: 'a.example/path' } },
    { firebase: { ...firebase, private_key: 'unused' } }, { extra: 'not saved' },
  ])('rejects invalid settings in case %#', update => {
    expect(() => normalize({ ...config, ...update })).toThrow();
  });
  test.each(['192.168.12.44', 'lecture-1.example.edu'])('accepts network address %s', host => {
    expect(normalize({ ...config, mode: 'network', host }).host).toBe(host);
  });
});

describe('host console on loopback', () => {
  let server, origin, store, start, close, hasBuild, saved;
  beforeEach(async () => {
    saved = null;
    store = {
      read: jest.fn(() => {
        if (!saved) throw Object.assign(new Error(), { code: 'NO_SETTINGS' });
        return saved;
      }),
      save: jest.fn((settings, replace) => {
        if (saved && !replace) throw Object.assign(new Error(), { code: 'EEXIST' });
        saved = settings;
      }),
    };
    close = jest.fn();
    start = jest.fn(async () => ({
      url: 'http://localhost:8081', close,
      status: () => ({ lecturerConnected: false, studentCount: 0, active: false }),
    }));
    hasBuild = jest.fn(() => true);
    server = createSetupServer({ store, hasBuild, start });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  async function post(route, body = {}, overrides = {}) {
    const response = await fetch(origin + '/api/' + route, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...overrides },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const data = await response.json();
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain(firebase.apiKey);
    expect(serialized).not.toContain('lee@');
    return { status: response.status, ...data };
  }

  test('a page load and status poll never probe saved settings or start the classroom', async () => {
    for (const url of ['/', '/fields.js', '/setup.js', '/setup.css', '/mark.svg', '/api/state']) {
      const response = await fetch(origin + url);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(await response.text()).not.toContain(firebase.apiKey);
    }
    for (const url of ['/api/start', '/data/example.json', '/api/launch', '/api/state?unknown=1']) {
      expect((await fetch(origin + url)).status).toBe(404);
    }
    expect(store.read).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
  test('only accepts the local setup host and same-origin JSON', async () => {
    const status = await new Promise((resolve, reject) => {
      http.get(origin, { headers: { Host: 'different.example' } }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject);
    });
    expect(status).toBe(403);
    for (const headers of [{ Origin: '' }, { Origin: 'https://different.example' }, { 'Content-Type': 'text/plain' }]) {
      expect((await post('launch', { settings: config }, headers)).status).toBe(403);
    }
    expect((await post('save', '{')).status).toBe(400);
    expect((await post('save', { settings: config, extra: 'x'.repeat(17000) })).status).toBe(400);
    expect(store.save).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
  test('rejects an invalid lecturer before saving or starting', async () => {
    expect(await post('launch', { settings: { ...config, lecturers: 'other@example.org' } }))
      .toMatchObject({ status: 400, field: 'lecturers' });
    expect(store.save).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });
  test('requires explicit replacement and uses the stored settings only after a start request', async () => {
    expect(await post('start')).toMatchObject({ code: 'NO_SETTINGS' });
    expect(await post('save', { settings: config })).toMatchObject({ saved: true, running: false });
    expect(saved).toEqual(expected);
    const change = { ...config, lecturers: 'other@um.edu.my' };
    expect(await post('launch', { settings: change })).toMatchObject({ code: 'EEXIST', saved: false });
    expect(saved).toEqual(expected);
    expect(await post('save', { settings: change, replace: true })).toMatchObject({ saved: true });
    expect(saved.lecturers).toEqual(['other@um.edu.my']);
    expect(await post('start')).toMatchObject({ running: true, lecturerConnected: false, studentCount: 0 });
    expect(start).toHaveBeenCalledWith(saved);
    expect(await post('save', { settings: config, replace: true })).toMatchObject({ code: 'RUNNING' });
    expect(await post('exit', { confirm: true })).toMatchObject({ code: 'RUNNING' });
    expect(await post('stop')).toMatchObject({ code: 'CONFIRM_STOP' });
    expect(close).not.toHaveBeenCalled();
    expect(await post('stop', { confirm: true })).toMatchObject({ running: false });
    expect(close).toHaveBeenCalledTimes(1);
  });
  test('the operator can close an idle launcher only after confirming', async () => {
    expect(await post('exit')).toMatchObject({ status: 400, code: 'CONFIRM_EXIT' });
    expect(server.listening).toBe(true);
    expect(await post('exit', { confirm: true })).toMatchObject({ status: 200, closed: true });
    expect(server.listening).toBe(false);
    expect(store.read).not.toHaveBeenCalled();
  });
  test('separates saving from startup and suppresses provider error details', async () => {
    hasBuild.mockReturnValue(false);
    expect(await post('launch', { settings: config })).toMatchObject({ saved: true, code: 'NO_BUILD' });
    expect(start).not.toHaveBeenCalled();
    hasBuild.mockReturnValue(true);
    start.mockRejectedValueOnce(new Error(firebase.apiKey));
    expect(await post('start')).toMatchObject({ code: 'FAILED' });
    expect(await post('start')).toMatchObject({ status: 200, running: true });
  });
  test('shutting down during startup waits for the new listener and closes it', async () => {
    let finish, enter;
    const pending = new Promise(resolve => { finish = resolve; });
    const started = new Promise(resolve => { enter = resolve; });
    start.mockImplementationOnce(() => { enter(); return pending; });
    const first = post('launch', { settings: config });
    await started;
    const stopping = server.closeClassroom();
    finish({ url: 'http://localhost:8081', status: () => ({}), close });
    await Promise.all([first, stopping]);
    expect(close).toHaveBeenCalledTimes(1);
    expect(await post('start')).toMatchObject({ code: 'BUSY' });
    await server.closeClassroom();
    expect(close).toHaveBeenCalledTimes(1);
  });
  test('serializes concurrent launches and rejects conflicting saves', async () => {
    let finish, enter;
    const pending = new Promise(resolve => { finish = resolve; });
    const started = new Promise(resolve => { enter = resolve; });
    start.mockImplementationOnce(() => { enter(); return pending; });
    const first = post('launch', { settings: config });
    await started;
    expect(await post('save', { settings: config, replace: true })).toMatchObject({ code: 'BUSY' });
    finish({ url: 'http://localhost:8081', status: () => ({}) });
    expect((await first).running).toBe(true);
    expect(store.save).toHaveBeenCalledTimes(1);
  });
});

describe('saving and replacing a configuration with memory-only file operations', () => {
  const makeStore = require('../setup/storage');
  function fakeStorage() {
    const memory = new Map();
    const fail = code => { throw Object.assign(new Error('simulated storage error'), { code }); };
    const io = {
      mkdirSync: jest.fn(),
      openSync: jest.fn((name, flag, mode) => {
        expect(flag).toBe('wx');
        expect(mode).toBe(0o600);
        if (memory.has(name)) fail('EEXIST');
        memory.set(name, '');
        return name;
      }),
      fsyncSync: jest.fn(),
      closeSync: jest.fn(),
      readFileSync(name) {
        if (!memory.has(name)) fail('ENOENT');
        return memory.get(name);
      },
      writeFileSync: jest.fn((name, value) => memory.set(name, value)),
      linkSync(from, to) {
        if (memory.has(to)) fail('EEXIST');
        memory.set(to, memory.get(from));
      },
      renameSync(from, to) {
        memory.set(to, memory.get(from));
        memory.delete(from);
      },
      rmSync: name => memory.delete(name),
    };
    return { io, memory, store: makeStore('fictional-memory', io) };
  }

  test('round-trips normalized settings and preserves them until replacement is confirmed', () => {
    const { store, memory } = fakeStorage();
    expect(() => store.read()).toThrow(expect.objectContaining({ code: 'NO_SETTINGS' }));
    store.save(config);
    expect(store.read()).toEqual(expected);
    const changed = { ...config, lecturers: 'another@um.edu.my' };
    expect(() => store.save(changed)).toThrow(expect.objectContaining({ code: 'EEXIST' }));
    expect(store.read()).toEqual(expected);
    expect(memory.size).toBe(1);
    store.save(changed, true);
    expect(store.read().lecturers).toEqual(['another@um.edu.my']);
    expect(memory.size).toBe(1);
  });

  test('an interrupted replacement leaves the earlier settings intact and removes the temporary entry', () => {
    const { store, memory, io } = fakeStorage();
    store.save(config);
    io.writeFileSync.mockImplementationOnce(() => { throw new Error('simulated failure'); });
    expect(() => store.save({ ...config, lecturers: 'different@um.edu.my' }, true)).toThrow('simulated failure');
    expect(store.read()).toEqual(expected);
    expect(io.closeSync).toHaveBeenCalledTimes(2);
    expect(memory.size).toBe(1);
  });

  test('bad input creates no entry, and malformed saved content never leaks to the caller', () => {
    const { store, memory } = fakeStorage();
    expect(() => store.save({ ...config, lecturers: [] })).toThrow();
    expect(memory.size).toBe(0);
    store.save(config);
    memory.set([...memory.keys()][0], 'malformed');
    expect(() => store.read()).toThrow(expect.objectContaining({ code: 'INVALID_SETTINGS' }));
  });
});
