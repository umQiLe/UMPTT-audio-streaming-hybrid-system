jest.mock('node:fs', () => { throw new Error('Expected an in-memory room'); });

const { EventEmitter } = require('node:events');
const WebSocketService = require('../src/services/websocket');
const { StatsService } = require('../src/services/statsService');

class Socket extends EventEmitter {
  constructor() {
    super();
    this.OPEN = 1;
    this.readyState = this.OPEN;
    this.outbox = [];
  }

  send(message) {
    this.outbox.push(JSON.parse(message));
  }

  transmit(type, payload) {
    this.emit('message', Buffer.from(JSON.stringify({ type, payload })));
  }

  close() {
    if (this.readyState === this.OPEN) {
      this.readyState = 3;
      this.emit('close');
    }
  }

  messages(type) {
    return this.outbox.filter(message => message.type === type);
  }

  last(type) {
    return this.messages(type).at(-1);
  }
}

const lecturer = { uid: 'host', name: 'Teacher', email: 'teacher@um.edu.my' };
const ada = { uid: 'ada', name: 'Ada', email: 'ada@siswa.um.edu.my' };
const lin = { uid: 'lin', name: 'Lin', email: 'lin@siswa-old.um.edu.my' };

describe('A synthetic lecturer and two students in an in-memory room', () => {
  let wss, stats, room, now;

  function connect(user) {
    const ws = new Socket();
    wss.clients.add(ws);
    ws.on('close', () => wss.clients.delete(ws));
    room.handleConnection(ws, user);
    return ws;
  }

  function start(user = lecturer) {
    const host = connect(user);
    host.transmit('register-as-host');
    return host;
  }

  function events(type) {
    return stats.getSessionStats().events.filter(event => event.type === type);
  }

  beforeEach(() => {
    wss = { clients: new Set() };
    now = 0;
    stats = new StatsService({ persist: false, now: () => now });
    room = new WebSocketService(wss, '127.0.0.1', stats);
  });

  test.each(['TEACHER@UM.EDU.MY ', ' teacher@gmail.com'])('accepts and normalizes staff address %s', email => {
    const host = start({ ...lecturer, email });
    expect(WebSocketService.isLecturer({ email })).toBe(true);
    expect(host.user.email).toBe(email.trim().toLowerCase());
    expect(room.hostWs).toBe(host);
    expect(host.last('system-session-status').payload).toEqual({
      active: true, startedAt: new Date(0).toISOString()
    });
  });

  test.each([null, {}, { uid: 'a', email: '@um.edu.my' }, { uid: '', email: 'a@gmail.com' },
    { uid: 'a', email: 'a@example.test' }, { ...lecturer, email_verified: false }])(
    'refuses an incomplete, unverified or unsupported identity', user => {
      const socket = connect(user);
      expect(socket.readyState).toBe(3);
      expect(room.clients.size).toBe(0);
      expect(socket.last('system-error')).toBeDefined();
    }
  );

  test('backfills students once, rejects a second lecturer and never lets a student become host', () => {
    const a = connect({ ...ada, role: 'lecturer' });
    a.transmit('register-as-host');
    expect(room.hostWs).toBeNull();
    expect(stats.currentSessionId).toBeNull();
    const host = start();
    const second = connect({ uid: 'teacher2', email: 'second@gmail.com' });
    expect(second.readyState).toBe(3);
    expect(second.last('system-error').payload).toMatch(/already/);
    const b = connect(lin);
    a.transmit('register-as-host');
    b.transmit('admin-kick-user', { uid: 'ada' });
    host.transmit('admin-toggle-session', { active: false });
    host.transmit('register-as-host');
    expect(room.hostWs).toBe(host);
    expect(room.isSessionActive).toBe(false);
    expect(host.last('system-participant-list').payload.participants.map(user => user.uid)).toEqual(['ada', 'lin']);
    expect(events('JOIN')).toHaveLength(2);
    expect(room.bannedUids.size).toBe(0);
  });

  test('grants the open floor once, ends each utterance once and retains the floor until released', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    a.transmit('request-to-speak');
    a.transmit('request-to-speak');
    expect(room.speaker).toBe(a);
    expect(events('REQUEST_TO_SPEAK')).toHaveLength(1);
    expect(events('SPEAK_GRANTED')).toHaveLength(1);
    expect(b.last('system-speaker-update').payload.speaker).toEqual({ uid: 'ada', name: 'Ada' });
    a.transmit('speaking-started');
    now += 500;
    a.transmit('speaking-started');
    b.transmit('speaking-started');
    now += 1500;
    a.transmit('finished-speaking');
    a.transmit('finished-speaking');
    b.transmit('release-floor');
    expect(room.speaker).toBe(a);
    expect(events('SPEAK_FINISHED')).toHaveLength(1);
    now += 500;
    a.transmit('release-floor');
    expect(room.speaker).toBeNull();
    expect(host.last('system-speaker-update').payload.speaker).toBeNull();
    expect(stats.getSessionStats()).toMatchObject({ activeUsers: 1, participationRate: '50.0', avgSpeakingDuration: '2.0' });
  });

  test('a silent connection cannot retain the floor, and the heartbeat ends with the server', () => {
    jest.useFakeTimers();
    try {
      wss = Object.assign(new EventEmitter(), { clients: new Set() });
      room = new WebSocketService(wss, '127.0.0.1', stats);
      const host = start();
      const student = connect(ada);
      host.ping = jest.fn(() => host.emit('pong'));
      student.ping = jest.fn();
      student.terminate = jest.fn(() => student.close());
      student.transmit('request-to-speak');
      student.transmit('speaking-started');
      now = 15000;
      jest.advanceTimersByTime(15000);
      expect(room.speaker).toBe(student);
      expect(student.ping).toHaveBeenCalledTimes(1);
      now = 30000;
      jest.advanceTimersByTime(15000);
      expect(student.terminate).toHaveBeenCalledTimes(1);
      expect(room.speaker).toBeNull();
      expect(events('FLOOR_RELEASED')).toHaveLength(1);
      expect(room.hostWs).toBe(host);
      expect(host.last('system-participant-list').payload.participants).toEqual([]);
      wss.emit('close');
      jest.advanceTimersByTime(30000);
      expect(host.ping).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  test('manual transfer closes the old interval, removes the queued student and records both grants', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    a.transmit('request-to-speak');
    a.transmit('speaking-started');
    b.transmit('request-to-speak');
    b.transmit('request-to-speak');
    expect(room.requestQueue).toEqual([b]);
    expect(b.last('system-request-acknowledged')).toBeDefined();
    expect(host.messages('system-student-request')).toHaveLength(1);
    now = 2500;
    host.transmit('admin-grant-floor', { uid: 'lin' });
    host.transmit('admin-grant-floor', { uid: 'lin' });
    expect(room.speaker).toBe(b);
    expect(room.requestQueue).toEqual([]);
    expect(host.last('system-request-queue').payload.queue).toEqual([]);
    b.transmit('speaking-started');
    now = 3500;
    host.transmit('admin-release-floor');
    const result = stats.getSessionStats();
    expect(result.dropOffRate).toBe('0.0');
    expect(result.studentPerformance.map(row => row.totalDuration)).toEqual(['2.5', '1.0']);
    expect(events('SPEAK_GRANTED')).toHaveLength(2);
    expect(events('FLOOR_RELEASED')).toHaveLength(2);
  });

  test('a late grant cannot interrupt speech after a cancellation or target an unqueued student', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    host.transmit('admin-grant-floor', { uid: lin.uid });
    expect(room.speaker).toBeNull();
    a.transmit('request-to-speak');
    a.transmit('speaking-started');
    b.transmit('request-to-speak');
    b.transmit('cancel-request');
    host.transmit('admin-grant-floor', { uid: lin.uid });
    expect(room.speaker).toBe(a);
    expect(b.messages('system-speak-granted')).toHaveLength(0);
    expect(events('FLOOR_RELEASED')).toHaveLength(0);
    expect(events('SPEAK_GRANTED')).toHaveLength(1);
    expect(stats.getSessionStats().dropOffRate).toBe('50.0');
  });

  test('honors pending moderation, self cancellation and removal by the lecturer', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    a.transmit('request-to-speak');
    b.transmit('request-to-speak');
    a.transmit('release-floor');
    a.transmit('request-to-speak');
    expect(room.requestQueue).toEqual([b, a]);
    expect(room.speaker).toBeNull();
    a.transmit('cancel-request');
    expect(a.last('system-request-cancelled')).toBeDefined();
    expect(room.requestQueue).toEqual([b]);
    host.transmit('admin-remove-request', { uid: 'lin' });
    expect(b.last('system-request-removed')).toBeDefined();
    expect(room.requestQueue).toEqual([]);
    expect(stats.getSessionStats().dropOffRate).toBe('66.7');
  });

  test('pausing clears the mic and queue and prevents new grants until resumed', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    a.transmit('request-to-speak');
    a.transmit('speaking-started');
    b.transmit('request-to-speak');
    now = 1500;
    host.transmit('admin-toggle-session', { active: false });
    a.transmit('request-to-speak');
    host.transmit('admin-grant-floor', { uid: 'lin' });
    expect(room.speaker).toBeNull();
    expect(room.requestQueue).toEqual([]);
    expect(b.last('system-request-cancelled')).toBeDefined();
    expect(a.last('system-session-status').payload).toEqual({ active: false, startedAt: new Date(0).toISOString() });
    expect(stats.getSessionStats().avgSpeakingDuration).toBe('1.5');
    host.transmit('admin-toggle-session', { active: true });
    b.transmit('request-to-speak');
    expect(room.speaker).toBe(b);
  });

  test('a host reconnect restores attendance, the original timer and bans without resurrecting the floor', () => {
    const original = start();
    const sessionId = stats.currentSessionId;
    const a = connect(ada);
    connect(lin);
    original.transmit('admin-kick-user', { uid: 'lin' });
    a.transmit('request-to-speak');
    a.transmit('speaking-started');
    now = 3000;
    original.close();
    expect(room.hostWs).toBeNull();
    expect(a.last('system-session-status').payload).toEqual({ active: false, startedAt: null });
    expect(stats.getSessionStats(sessionId).avgSpeakingDuration).toBe('3.0');
    now += 3000;
    const fresh = start();
    original.emit('close');
    expect(room.hostWs).toBe(fresh);
    expect(stats.currentSessionId).toBe(sessionId);
    expect(fresh.last('system-session-status').payload.startedAt).toBe(new Date(0).toISOString());
    expect(fresh.last('system-banned-list').payload.bannedList[0].uid).toBe('lin');
    expect(events('JOIN')).toHaveLength(2);
    expect(room.speaker).toBeNull();
  });

  test('a paused room reports host absence, then stays paused on a quick refresh until resumed', () => {
    const host = start();
    const a = connect(ada);
    const originalId = stats.currentSessionId;
    const pausedStatus = { active: false, startedAt: stats.getSessionStart() };
    host.transmit('admin-toggle-session', { active: false });
    expect(a.last('system-session-status').payload).toEqual(pausedStatus);
    host.close();
    expect(a.last('system-session-status').payload).toEqual({ active: false, startedAt: null });
    now += 4000;
    const replacement = start();
    expect(stats.currentSessionId).toBe(originalId);
    expect(replacement.last('system-session-status').payload).toEqual(pausedStatus);
    expect(a.last('system-session-status').payload).toEqual(pausedStatus);
    expect(replacement.last('system-participant-list').payload.participants).toEqual([ada]);
    a.transmit('request-to-speak');
    expect(room.speaker).toBeNull();
    replacement.transmit('admin-toggle-session', { active: true });
    a.transmit('request-to-speak');
    expect(room.speaker).toBe(a);
  });

  test.each([
    ['different lecturer', { uid: 'other', email: 'other@um.edu.my' }, 1],
    ['same lecturer after the grace period', lecturer, 10000]
  ])('requires explicit rejoin for a new class with the %s', (_label, nextLecturer, delay) => {
    const prior = start();
    const previousId = stats.currentSessionId;
    const a = connect(ada);
    connect(lin);
    prior.transmit('admin-kick-user', { uid: lin.uid });
    prior.transmit('admin-toggle-session', { active: false });
    prior.close();
    now += delay;
    const next = start(nextLecturer);
    expect(stats.currentSessionId).not.toBe(previousId);
    expect(room.isSessionActive).toBe(true);
    expect(a.readyState).toBe(3);
    expect(a.last('system-error').payload).toMatch(/rejoin/i);
    expect(room.findClientByUid(ada.uid)).toBeNull();
    expect(next.messages('system-participant-list')).toEqual([
      { type: 'system-participant-list', payload: { participants: [] } }
    ]);
    expect(next.last('system-banned-list').payload.bannedList).toEqual([]);
    expect(stats.getSessionStats().studentPerformance).toEqual([]);
    a.transmit('request-to-speak');
    expect(room.speaker).toBeNull();
    const rejoined = connect(ada);
    rejoined.transmit('request-to-speak');
    expect(room.speaker).toBe(rejoined);
    expect(events('JOIN').map(event => event.uid)).toEqual([ada.uid]);
  });

  test('keeps first-time waiters and students who joined explicitly after the previous class', () => {
    const original = connect(ada);
    const teacher = start();
    expect(teacher.last('system-participant-list').payload.participants).toEqual([ada]);
    teacher.close();
    const waiting = connect(lin);
    const next = start({ uid: 'other', email: 'other@um.edu.my' });
    expect(original.readyState).toBe(3);
    expect(waiting.readyState).toBe(waiting.OPEN);
    expect(next.last('system-participant-list').payload.participants).toEqual([lin]);
    expect(events('JOIN').map(event => event.uid)).toEqual([lin.uid]);
  });

  test('replacement and disconnect drop stale requests and prevent late events changing the new membership', () => {
    start();
    const a = connect(ada);
    const old = connect(lin);
    a.transmit('request-to-speak');
    old.transmit('request-to-speak');
    const fresh = connect(lin);
    expect(old.readyState).toBe(3);
    expect(room.requestQueue).toEqual([]);
    a.close();
    fresh.transmit('request-to-speak');
    old.emit('close');
    old.transmit('cancel-request');
    expect(room.speaker).toBe(fresh);
    expect(room.findClientByUid('lin')).toBe(fresh);
    expect(events('JOIN')).toHaveLength(2);
  });

  test('a kick finishes active speech, prevents re-entry, and can be reversed', () => {
    const host = start();
    const a = connect(ada);
    a.transmit('request-to-speak');
    a.transmit('speaking-started');
    now += 2000;
    host.transmit('admin-kick-user', { uid: 'ada' });
    expect(room.speaker).toBeNull();
    expect(stats.getSessionStats().avgSpeakingDuration).toBe('2.0');
    expect(a.readyState).toBe(3);
    expect(connect(ada).readyState).toBe(3);
    host.transmit('admin-unkick-user', { uid: 'ada' });
    expect(connect(ada).readyState).toBe(1);
  });

  test('relays media messages only to the intended participant and records partial measurements', () => {
    const host = start();
    const a = connect(ada);
    const b = connect(lin);
    const offer = { type: 'offer', sdp: 'example-offer' };
    const answer = { type: 'answer', sdp: 'example-answer' };
    const candidate = { candidate: 'example-candidate' };
    a.transmit('webrtc-offer', offer);
    expect(host.last('webrtc-offer')).toMatchObject({ from: 'ada', payload: offer });
    host.transmit('webrtc-answer', { targetUid: 'ada', sdp: answer });
    expect(a.last('webrtc-answer').payload).toEqual(answer);
    expect(b.last('webrtc-answer')).toBeUndefined();
    a.transmit('webrtc-ice-candidate', { targetUid: null, candidate });
    expect(host.last('webrtc-ice-candidate')).toMatchObject({ from: 'ada', payload: candidate });
    host.transmit('webrtc-ice-candidate', { targetUid: 'lin', candidate });
    expect(b.last('webrtc-ice-candidate').payload).toEqual(candidate);
    a.transmit('webrtc-stats', { jitter: 3 });
    a.transmit('webrtc-stats', { rtt: 35 });
    expect(stats.getSessionStats()).toMatchObject({ avgAudioLatency: '35.0', maxJitter: '3.000' });
  });

  test('ignores malformed messages and keeps responding to ordinary pings', () => {
    const host = start();
    const a = connect(ada);
    for (const raw of ['{', 'null', '[]', '1', '{}', '{"type":false}']) {
      host.emit('message', raw);
    }
    for (const type of ['admin-kick-user', 'admin-remove-request', 'admin-toggle-session',
      'admin-grant-floor', 'admin-unkick-user', 'webrtc-answer', 'webrtc-ice-candidate',
      'latency-update', 'webrtc-stats']) {
      host.transmit(type);
      host.transmit(type, null);
      host.transmit(type, { uid: [], active: 'false' });
    }
    expect(room.isSessionActive).toBe(true);
    expect(room.clients.size).toBe(2);
    expect(stats.getSessionStats().webrtcSamples).toEqual([]);
    a.transmit('ping');
    expect(a.last('pong')).toBeDefined();
  });
});
