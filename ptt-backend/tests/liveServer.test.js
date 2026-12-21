const fs = require('node:fs');
const path = require('node:path');
const { on, once } = require('node:events');
const { WebSocket } = require('ws');
const { StatsService } = require('../src/services/statsService');
const { normalize } = require('../setup/fields');
const startClassroom = require('../src/liveServer');
const { buildFiles } = require('../src/webBuild');

const settings = normalize({
  mode: 'local',
  lecturers: ['lecturer@um.edu.my'],
  firebase: { projectId: 'class-test', apiKey: 'fictional-class-browser-value', appId: '1:55555:web:abcde12345' },
});
const people = {
  host: { uid: 'lecturer', email: 'lecturer@um.edu.my', emailVerified: true },
  aya: { uid: 'aya', name: 'Aya', email: 'aya@siswa.um.edu.my', emailVerified: true },
};
const files = {
  'index.html': '<title>Classroom</title>',
  'logo.png': 'dummy logo',
  'vad-processor.js': '/* worklet */',
  'assets/room-A0.js': '/* chunk */',
  'assets/style-A0.css': 'body{}',
  'assets/helper-0.gif': 'dummy assistant graphic',
  'unlisted.js': 'not part of this release',
  'build-manifest.json': JSON.stringify({
    'index.html': { isEntry: true, file: 'assets/room-A0.js', css: ['assets/style-A0.css'], assets: ['assets/helper-0.gif'] },
  }),
};

describe('live server with a fake identity provider and generated build fixture', () => {
  let directory, server, origin, verifyUser, clients;
  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(__dirname, 'web-test-'));
    fs.mkdirSync(path.join(directory, 'assets'));
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), text);
  });
  afterAll(() => {
    for (const name of Object.keys(files)) fs.unlinkSync(path.join(directory, name));
    fs.rmdirSync(path.join(directory, 'assets'));
    fs.rmdirSync(directory);
  });
  beforeEach(async () => {
    verifyUser = jest.fn(async proof => {
      if (!Object.hasOwn(people, proof)) throw Object.assign(new Error('provider details'), { code: 'ACCOUNT_NOT_ALLOWED' });
      return people[proof];
    });
    clients = [];
    server = await startClassroom({ settings, directory, verifyUser, stats: new StatsService({ persist: false }), port: 0 });
    origin = server.url.replace('localhost', '127.0.0.1');
  });
  afterEach(async () => {
    for (const client of clients) {
      await client.inbox.return();
      client.socket.terminate();
    }
    await server.close();
  });

  async function connect() {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/ws', { origin });
    const inbox = on(socket, 'message', { signal: AbortSignal.timeout(3000) });
    clients.push({ socket, inbox });
    await once(socket, 'open');
    const send = (type, payload) => socket.send(JSON.stringify({ type, payload }));
    const identify = proof => send('authenticate', { proof });
    async function receive(type) {
      for (;;) {
        const { value } = await inbox.next();
        const frame = JSON.parse(value[0]);
        if (frame.type === type) return frame.payload;
      }
    }
    return { socket, send, receive, identify };
  }

  test('serves only the public build and the four browser fields', async () => {
    const config = await fetch(origin + '/api/classroom/config');
    expect(config.headers.get('cache-control')).toMatch(/no-store/);
    expect(await config.json()).toEqual(settings.firebase);
    const health = await fetch(origin + '/api/health');
    expect(await health.json()).toEqual({ status: 'ok' });
    expect(health.headers.get('permissions-policy')).toContain('microphone=(self)');
    for (const url of ['/', '/statistics', '/assets/room-A0.js', '/assets/style-A0.css', '/assets/helper-0.gif', '/vad-processor.js', '/logo.png']) {
      expect((await fetch(origin + url)).status).toBe(200);
    }
    for (const url of ['/unlisted.js', '/build-manifest.json', '/api/state', '/setup.js', '/setup', '/api/missing']) {
      expect((await fetch(origin + url)).status).toBe(404);
    }
    expect((await fetch(origin + '/api/launch', { method: 'POST' })).status).toBe(404);
    expect((await fetch(origin + '/', { headers: { Origin: 'https://another.example' } })).status).toBe(403);
    expect((await fetch(origin + '/api/system/info')).status).toBe(401);
    expect(verifyUser).not.toHaveBeenCalled();
  });
  test('checks the requester’s role without disclosing the allowlist', async () => {
    const access = label => fetch(origin + '/api/classroom/access', {
      headers: label ? { Authorization: 'Bearer ' + label } : {},
    });
    expect((await access()).status).toBe(401);
    expect((await access('unlisted')).status).toBe(403);
    expect(await (await access('host')).json()).toEqual({ role: 'lecturer' });
    expect(await (await access('aya')).json()).toEqual({ role: 'student' });
  });
  test('a missing build, missing HTTPS option, or port collision prevents startup', async () => {
    expect(buildFiles(path.join(directory, 'missing'))).toBeNull();
    await expect(startClassroom({ settings, directory: path.join(directory, 'missing'), verifyUser, port: 0 }))
      .rejects.toMatchObject({ code: 'NO_BUILD' });
    await expect(startClassroom({ settings: { ...settings, mode: 'network' }, directory, verifyUser, port: 0 }))
      .rejects.toMatchObject({ code: 'TLS_MISSING' });
    await expect(startClassroom({ settings, directory, verifyUser, port: Number(new URL(origin).port) }))
      .rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
  test('rejects unexpected socket origins and query strings before verification', async () => {
    for (const [endpoint, from] of [['/ws', 'https://another.example'], ['/ws?role=host', origin]]) {
      const socket = new WebSocket(origin.replace('http:', 'ws:') + endpoint, { origin: from });
      const [error] = await once(socket, 'error');
      expect(error.message).toContain('401');
    }
    expect(verifyUser).not.toHaveBeenCalled();
  });
  test('denies actions before identification and returns a generic error for disallowed accounts', async () => {
    const early = await connect();
    early.send('register-as-host');
    expect(await early.receive('system-error')).toMatch(/sign-in/);
    expect(verifyUser).not.toHaveBeenCalled();
    const other = await connect();
    other.identify('unknown');
    const message = await other.receive('system-error');
    expect(message).toMatch(/denied/);
    expect(message).not.toContain('provider details');
    expect(server.status()).toEqual({ lecturerConnected: false, studentCount: 0, active: false });
  });
  test('room and reports share the same verified identity and the console reports live counts', async () => {
    const host = await connect();
    host.identify('host');
    await host.receive('system-welcome');
    host.send('register-as-host');
    expect(await host.receive('system-session-status')).toMatchObject({ active: true });
    const student = await connect();
    student.identify('aya');
    await student.receive('system-welcome');
    student.send('request-to-speak');
    await student.receive('system-speak-granted');
    expect(server.status()).toEqual({ lecturerConnected: true, studentCount: 1, active: true });
    const get = label => fetch(origin + '/api/session/current/stats', { headers: { Authorization: 'Bearer ' + label } });
    expect((await get('aya')).status).toBe(403);
    expect(await (await get('host')).json()).toMatchObject({ totalUsers: 1 });
    host.send('admin-toggle-session', { active: false });
    await host.receive('system-session-status');
    expect(server.status()).toMatchObject({ lecturerConnected: true, active: false });
  });
  test('ignores extra actions and disconnected sockets during asynchronous admission', async () => {
    let finish, enter;
    const pending = new Promise(resolve => { finish = resolve; });
    const entered = new Promise(resolve => { enter = resolve; });
    verifyUser.mockImplementationOnce(() => { enter(); return pending; });
    const client = await connect();
    client.identify('host');
    client.send('register-as-host');
    await entered;
    client.socket.close();
    await once(client.socket, 'close');
    finish(people.host);
    await new Promise(resolve => setImmediate(resolve));
    expect(server.status()).toEqual({ lecturerConnected: false, studentCount: 0, active: false });
  });
});
