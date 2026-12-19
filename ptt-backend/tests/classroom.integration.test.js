const { createServer } = require('node:http');
const { once, on } = require('node:events');
const express = require('express');
const { WebSocket, WebSocketServer } = require('ws');
const { StatsService } = require('../src/services/statsService');
const WebSocketService = require('../src/services/websocket');
const reports = require('../src/services/reportService');
const createSessionApi = require('../src/sessionApi');

// These labels select in-memory fixtures. Neither the production entry point
// nor an identity provider is imported by this loopback test.
const people = {
  host: { uid: 'lecturer', email: 'lecturer@um.edu.my' },
  other: { uid: 'second', email: 'second@um.edu.my' },
  aya: { uid: 'aya', name: 'Aya', email: 'aya@siswa.um.edu.my' },
  ben: { uid: 'ben', name: 'Ben', email: 'ben@siswa-old.um.edu.my' },
  pending: { uid: 'unverified', email: 'user@um.edu.my', emailVerified: false },
};
const verifyUser = async label => {
  if (!Object.hasOwn(people, label)) throw new Error('No such participant');
  return people[label];
};

describe('Classroom over loopback HTTP and WebSocket', () => {
  let server, wss, origin, stats, clients, now;

  beforeEach(async () => {
    now = Date.UTC(2026, 0, 5, 8);
    clients = [];
    stats = new StatsService({ persist: false, now: () => now });
    const app = express();
    app.use('/api', createSessionApi({
      stats, reports, verifyUser, systemInfo: () => ({ ssid: 'Classroom demo', ip: '127.0.0.1' }),
    }));
    server = createServer(app);
    wss = new WebSocketServer({ server });
    const room = new WebSocketService(wss, '127.0.0.1', stats);
    wss.on('connection', (ws, req) => room.handleConnection(ws, people[req.url.slice(1)]));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + server.address().port;
  });

  afterEach(async () => {
    for (const client of clients) {
      await client.inbox.return();
      client.socket.terminate();
    }
    for (const socket of wss.clients) socket.terminate();
    await new Promise(resolve => wss.close(resolve));
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });

  async function join(label) {
    const socket = new WebSocket(origin.replace('http:', 'ws:') + '/' + label);
    const inbox = on(socket, 'message', { signal: AbortSignal.timeout(4500) });
    clients.push({ socket, inbox });
    const send = (type, payload) => socket.send(JSON.stringify({ type, payload }));
    async function receive(type) {
      for (;;) {
        const { value } = await inbox.next();
        const message = JSON.parse(value[0]);
        if (message.type === type) return message.payload;
      }
    }
    await receive('system-welcome');
    // An ordered ping is an acknowledgement of all earlier messages from this
    // client. The test clock never advances on a timer or arbitrary sleep.
    const sync = async () => {
      send('ping');
      await receive('pong');
    };
    if (label === 'host') {
      send('register-as-host');
      expect(await receive('system-session-status')).toMatchObject({ active: true });
    }
    return { send, receive, sync };
  }

  function get(path, label) {
    const headers = label ? { Authorization: 'Bearer ' + label } : {};
    return fetch(origin + '/api/' + path, { headers });
  }

  test('duplicate request, handoff, interrupted speech and pause produce a consistent owner report', async () => {
    const host = await join('host');
    const aya = await join('aya');
    const ben = await join('ben');
    aya.send('request-to-speak');
    await aya.receive('system-speak-granted');
    aya.send('speaking-started');
    await aya.sync();
    ben.send('request-to-speak');
    ben.send('request-to-speak');
    await ben.sync();

    now += 2500;
    host.send('admin-grant-floor', { uid: 'ben' });
    await ben.receive('system-speak-granted');
    ben.send('speaking-started');
    ben.send('webrtc-stats', { rtt: 92, jitter: 4 });
    await ben.sync();
    now += 1000;
    host.send('admin-toggle-session', { active: false });
    expect(await host.receive('system-session-status')).toMatchObject({ active: false });

    const response = await get('session/current/stats', 'host');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    const data = await response.json();
    expect(data).toMatchObject({
      totalUsers: 2, activeUsers: 2, participationRate: '100.0', dropOffRate: '0.0',
      avgAudioLatency: '92.0', maxJitter: '4.000',
    });
    for (const type of ['REQUEST_TO_SPEAK', 'SPEAK_GRANTED', 'FLOOR_RELEASED']) {
      expect(data.events.filter(e => e.type === type)).toHaveLength(2);
    }
    expect(data.studentPerformance.map(row => row.totalDuration)).toEqual(['2.5', '1.0']);
    const report = await get('session/' + data.sessionId + '/report', 'host');
    expect(report.status).toBe(200);
    expect(report.headers.get('content-type')).toContain('application/pdf');
    expect(report.headers.get('content-disposition')).toContain(data.sessionId + '.pdf');
    const file = Buffer.from(await report.arrayBuffer());
    expect(file.subarray(0, 5).toString()).toBe('%PDF-');
    expect(file.subarray(-12).toString().trim()).toMatch(/%%EOF$/);
  });

  test.each(['session/current/stats', 'session/current/report', 'system/info'])(
    '%s requires a verified lecturer even with an active room', async path => {
      await join('host');
      for (const [name, code] of [[null, 401], ['unknown', 401], ['pending', 403], ['aya', 403]]) {
        const response = await get(path, name);
        expect(response.status).toBe(code);
        expect(response.headers.get('cache-control')).toContain('no-store');
        expect(Object.keys(await response.json())).toEqual(['error']);
      }
    }
  );

  test('a different lecturer cannot read the roster by ID or through the current session alias', async () => {
    expect((await get('session/current/stats', 'host')).status).toBe(404);
    await join('host');
    await join('aya');
    const id = stats.currentSessionId;
    for (const key of ['current', id]) {
      for (const kind of ['stats', 'report']) {
        const response = await get('session/' + key + '/' + kind, 'other');
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: 'No matching session' });
      }
    }
    expect((await get('session/missing/stats', 'host')).status).toBe(404);
    expect(await (await get('system/info', 'host')).json()).toMatchObject({ ssid: 'Classroom demo' });
  });

  test('a large fictional roster produces a complete multi-page PDF including system health', async () => {
    await join('host');
    for (let i = 1; i <= 75; i++) {
      stats.addUser({
        uid: 'student-' + i,
        name: 'Demo student with a very long name ' + i,
        email: 'student-' + i + '@siswa.um.edu.my',
      });
    }
    const data = await (await get('session/current/stats', 'host')).json();
    expect(data).toMatchObject({ totalUsers: 75, activeUsers: 0, maxJitter: null, avgAudioLatency: null });
    const response = await get('session/current/report', 'host');
    expect(response.status).toBe(200);
    const pdf = Buffer.from(await response.arrayBuffer()).toString('latin1');
    expect((pdf.match(/\/Type\s*\/Page\b/g) || []).length).toBeGreaterThanOrEqual(4);
    expect(pdf.trim()).toMatch(/%%EOF$/);
  });
});
