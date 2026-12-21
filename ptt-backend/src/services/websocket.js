const defaultStats = require('./statsService');

const STAFF_DOMAINS = new Set(['um.edu.my', 'gmail.com']);
const STUDENT_DOMAINS = new Set(['siswa.um.edu.my', 'siswa-old.um.edu.my']);
const HEARTBEAT_MS = 15_000;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validUid = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 128;

// The caller supplies the verified server-side identity. Neither a socket
// message nor a client-provided role is an authority for room permissions.
function roleOf(user) {
  if (user?.email_verified === false || user?.emailVerified === false) return null;
  if (typeof user?.email !== 'string') return null;
  const email = user.email.trim().toLowerCase();
  const match = email.match(/^([^\s@]+)@([^\s@]+)$/);
  if (!match || match[1].startsWith('.') || match[1].endsWith('.') || match[1].includes('..')) return null;
  if (STAFF_DOMAINS.has(match[2])) return 'lecturer';
  if (STUDENT_DOMAINS.has(match[2])) return 'student';
  return null;
}

function isLecturer(user) {
  return roleOf(user) === 'lecturer';
}

function roomProfile(user) {
  const email = user.email.trim().toLowerCase();
  return {
    uid: user.uid,
    email,
    name: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : email.split('@')[0],
    picture: typeof user.picture === 'string' ? user.picture : undefined
  };
}

class WebSocketService {
  constructor(wss, serverIP, stats = defaultStats) {
    this.wss = wss;
    this.serverIP = serverIP;
    this.stats = stats;
    this.clients = new Map();
    this.hostWs = null;
    this.speaker = null;
    this.isSpeaking = false;
    this.requestQueue = [];
    this.bannedUids = new Map();
    this.paused = false;
    this.awaitingResume = new Set();
    this.sessionId = null;
    this.awaitingPong = new WeakSet();
    // Browser WebSocket stacks answer protocol pings even when a background
    // tab throttles its JavaScript timers. Detect a silent Wi-Fi drop from
    // this end too, so an unreachable speaker cannot keep the floor forever.
    if (wss.once) {
      const heartbeat = setInterval(() => this.checkConnections(), HEARTBEAT_MS);
      heartbeat.unref?.();
      wss.once('close', () => clearInterval(heartbeat));
    }
  }

  checkConnections() {
    for (const ws of this.clients.keys()) {
      if (this.awaitingPong.has(ws) || ws.readyState !== ws.OPEN) {
        this.handleDisconnect(ws);
        ws.terminate();
        continue;
      }
      this.awaitingPong.add(ws);
      ws.ping();
    }
  }

  get isSessionActive() {
    return this.hostWs !== null && !this.paused;
  }

  send(ws, data) {
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
  }

  broadcast(data) {
    // Only admitted clients belong to this room.
    for (const client of this.clients.keys()) this.send(client, data);
  }

  sessionStatus() {
    const startedAt = this.hostWs ? this.stats.getSessionStart() : null;
    return { type: 'system-session-status', payload: { active: this.isSessionActive, startedAt } };
  }

  speakerUpdate() {
    if (!this.speaker) return { type: 'system-speaker-update', payload: { speaker: null } };
    const { uid, name, picture } = this.speaker.user;
    return { type: 'system-speaker-update', payload: { speaker: { uid, name, picture } } };
  }

  broadcastSpeakerUpdate() {
    this.broadcast(this.speakerUpdate());
  }

  broadcastParticipantList() {
    if (!this.hostWs) return;
    const participants = [...this.clients.keys()]
      .filter(client => client !== this.hostWs)
      .map(client => client.user);
    this.send(this.hostWs, { type: 'system-participant-list', payload: { participants } });
  }

  broadcastRequestQueue() {
    if (!this.hostWs) return;
    const queue = this.requestQueue.map(client => client.user);
    this.send(this.hostWs, { type: 'system-request-queue', payload: { queue } });
  }

  broadcastBannedList() {
    this.send(this.hostWs, {
      type: 'system-banned-list',
      payload: { bannedList: [...this.bannedUids.values()] }
    });
  }

  findClientByUid(uid) {
    for (const [client, clientUid] of this.clients) {
      if (clientUid === uid && client.readyState === client.OPEN) return client;
    }
    return null;
  }

  handleConnection(ws, user) {
    const reject = message => {
      this.send(ws, { type: 'system-error', payload: message });
      ws.close();
    };
    const role = roleOf(user);
    if (!role || !validUid(user.uid)) return reject('A valid university or lecturer account is required.');
    if (this.bannedUids.has(user.uid)) return reject('You have been kicked from this session.');

    for (const [client, uid] of this.clients) {
      if (uid === user.uid) {
        if (client === ws) return;
        // Remove the old membership first. Its eventual close event must not
        // tear down the replacement connection or clear its microphone.
        this.handleDisconnect(client);
        client.close();
      } else if (role === 'lecturer' && isLecturer(client.user)) {
        return reject('A lecturer is already in the session. Only one lecturer is allowed.');
      }
    }

    ws.user = roomProfile(user);
    this.clients.set(ws, user.uid);
    ws.on('pong', () => this.awaitingPong.delete(ws));
    ws.on('message', message => this.handleMessage(ws, message));
    ws.on('close', () => this.handleDisconnect(ws));
    ws.on('error', () => this.handleDisconnect(ws));

    this.send(ws, this.sessionStatus());
    this.send(ws, { type: 'system-welcome', payload: { user: ws.user, serverIP: this.serverIP } });
    this.send(ws, this.speakerUpdate());
    if (role === 'student' && this.hostWs) this.stats.addUser(ws.user);
    this.broadcastParticipantList();
  }

  registerHost(ws) {
    if (!isLecturer(ws.user) || (this.hostWs && this.hostWs !== ws)) {
      this.send(ws, { type: 'system-error', payload: 'Only the lecturer can host this session.' });
      return;
    }
    if (this.hostWs !== ws) {
      const id = this.stats.startOrResumeSession(ws.user.uid);
      if (this.sessionId !== id) {
        this.paused = false;
        this.bannedUids.clear();
        // Only sockets from the previous class need to rejoin. Detach them
        // before assigning the new host or publishing any attendance data.
        for (const student of this.awaitingResume) {
          this.clients.delete(student);
          this.send(student, {
            type: 'system-error',
            payload: 'The previous class has ended. Please rejoin to enter the new session.'
          });
          student.close();
        }
      }
      this.awaitingResume.clear();
      this.sessionId = id;
      this.hostWs = ws;
      for (const client of this.clients.keys()) {
        if (client !== ws) this.stats.addUser(client.user);
      }
      this.broadcast(this.sessionStatus());
    } else {
      // Repeated registration is a state refresh, not a request to unpause.
      this.send(ws, this.sessionStatus());
    }
    this.broadcastParticipantList();
    this.broadcastRequestQueue();
    this.broadcastBannedList();
  }

  setActive(active) {
    if (!this.hostWs || typeof active !== 'boolean' || active === this.isSessionActive) return;
    this.paused = !active;
    if (this.paused) this.clearFloor();
    this.broadcast(this.sessionStatus());
  }

  clearFloor() {
    this.handleReleaseFloor(this.speaker);
    for (const client of this.requestQueue) {
      this.stats.logEvent('REQUEST_CANCELLED', client.user.uid);
      this.send(client, { type: 'system-request-cancelled' });
    }
    this.requestQueue = [];
    this.broadcastRequestQueue();
  }

  handleMessage(ws, message) {
    if (!this.clients.has(ws) || ws.readyState !== ws.OPEN) return;
    let parsed;
    try {
      parsed = JSON.parse(message);
    } catch {
      return;
    }
    if (!isObject(parsed) || typeof parsed.type !== 'string') return;
    const { type, payload } = parsed;
    if (type === 'ping') return this.send(ws, { type: 'pong' });
    if (type === 'register-as-host') return this.registerHost(ws);
    if (type.startsWith('admin-')) {
      if (ws === this.hostWs) this.handleAdmin(type, payload);
      return;
    }
    if (!this.isSessionActive || !this.hostWs) {
      if (type === 'request-to-speak') {
        this.send(ws, this.sessionStatus());
      }
      return;
    }
    if (type === 'latency-update') {
      if (isObject(payload)) this.stats.addLatencySample(ws.user.uid, payload.rtt);
      return;
    }
    if (type === 'webrtc-stats') {
      if (isObject(payload)) this.stats.addWebRTCSample(ws.user.uid, payload);
      return;
    }
    if (type.startsWith('webrtc-')) return this.relaySignal(ws, type, payload);
    if (ws === this.hostWs) return;

    switch (type) {
      case 'request-to-speak':
        this.handleRequestToSpeak(ws);
        break;
      case 'cancel-request':
        this.handleCancelRequest(ws);
        break;
      case 'speaking-started':
        if (this.speaker === ws && !this.isSpeaking) {
          this.isSpeaking = true;
          this.stats.logEvent('SPEAK_PULSE', ws.user.uid);
        }
        break;
      case 'finished-speaking':
        this.handleFinishedSpeaking(ws);
        break;
      case 'release-floor':
        this.handleReleaseFloor(ws);
        break;
    }
  }

  handleAdmin(type, payload) {
    if (type === 'admin-release-floor') return this.handleReleaseFloor(this.speaker);
    if (!isObject(payload)) return;
    if (type === 'admin-toggle-session') return this.setActive(payload.active);
    if (!validUid(payload.uid) || payload.uid === this.hostWs.user.uid) return;
    switch (type) {
      case 'admin-kick-user':
        this.handleAdminKick(payload.uid);
        break;
      case 'admin-unkick-user':
        if (this.bannedUids.delete(payload.uid)) this.broadcastBannedList();
        break;
      case 'admin-remove-request':
        this.handleAdminRemoveRequest(payload.uid);
        break;
      case 'admin-grant-floor':
        // A cancellation can arrive while the lecturer is clicking Grant.
        this.grantMic(this.requestQueue.find(client => client.user.uid === payload.uid));
        break;
    }
  }

  relaySignal(ws, type, payload) {
    if (!isObject(payload)) return;
    if (ws === this.hostWs) {
      if (!validUid(payload.targetUid)) return;
      const target = this.findClientByUid(payload.targetUid);
      if (!target || target === ws) return;
      if (type === 'webrtc-answer' && isObject(payload.sdp)) {
        this.send(target, { type, payload: payload.sdp });
      } else if (type === 'webrtc-ice-candidate' && isObject(payload.candidate)) {
        this.send(target, { type, payload: payload.candidate });
      }
    } else if (type === 'webrtc-offer' && typeof payload.sdp === 'string') {
      this.send(this.hostWs, { type, payload, from: ws.user.uid });
    } else if (type === 'webrtc-ice-candidate' && isObject(payload.candidate)) {
      this.send(this.hostWs, { type, payload: payload.candidate, from: ws.user.uid });
    }
  }

  handleDisconnect(ws) {
    if (!this.clients.delete(ws)) return;
    if (ws === this.hostWs) {
      this.hostWs = null;
      this.awaitingResume = new Set(this.clients.keys());
      this.clearFloor();
      this.stats.endSession();
      this.broadcast(this.sessionStatus());
      return;
    }
    this.awaitingResume.delete(ws);
    this.handleReleaseFloor(ws);
    this.handleCancelRequest(ws);
    this.broadcastParticipantList();
  }

  handleRequestToSpeak(ws) {
    if (this.speaker === ws) return this.send(ws, { type: 'system-speak-granted' });
    if (this.requestQueue.includes(ws)) return this.send(ws, { type: 'system-request-acknowledged' });

    this.stats.logEvent('REQUEST_TO_SPEAK', ws.user.uid);
    // Once someone is waiting, the lecturer controls the handoff.
    if (!this.speaker && this.requestQueue.length === 0) return this.grantMic(ws);
    this.requestQueue.push(ws);
    this.broadcastRequestQueue();
    this.send(ws, { type: 'system-request-acknowledged' });
    const { uid, name, email } = ws.user;
    this.send(this.hostWs, { type: 'system-student-request', payload: { uid, name, email } });
  }

  handleCancelRequest(ws, removed = false) {
    const index = this.requestQueue.indexOf(ws);
    if (index === -1) return;
    this.requestQueue.splice(index, 1);
    this.stats.logEvent(removed ? 'REQUEST_REMOVED' : 'REQUEST_CANCELLED', ws.user.uid);
    this.broadcastRequestQueue();
    if (this.clients.has(ws)) {
      this.send(ws, { type: removed ? 'system-request-removed' : 'system-request-cancelled' });
    }
  }

  handleAdminRemoveRequest(uid) {
    const client = this.requestQueue.find(ws => ws.user.uid === uid);
    if (client) this.handleCancelRequest(client, true);
  }

  handleReleaseFloor(ws, announce = true) {
    if (!ws || this.speaker !== ws) return;
    this.stats.logEvent('FLOOR_RELEASED', ws.user.uid);
    this.speaker = null;
    this.isSpeaking = false;
    if (announce) this.broadcastSpeakerUpdate();
  }

  grantMic(ws) {
    if (!this.isSessionActive || !ws || ws.readyState !== ws.OPEN || !this.clients.has(ws) || ws === this.hostWs) return;
    if (this.speaker === ws) return this.send(ws, { type: 'system-speak-granted' });
    this.handleReleaseFloor(this.speaker, false);
    this.speaker = ws;
    const index = this.requestQueue.indexOf(ws);
    if (index !== -1) {
      this.requestQueue.splice(index, 1);
      this.broadcastRequestQueue();
    }
    this.stats.logEvent('SPEAK_GRANTED', ws.user.uid);
    this.send(ws, { type: 'system-speak-granted' });
    this.broadcastSpeakerUpdate();
  }

  handleFinishedSpeaking(ws) {
    // A student can release the talk button and keep the floor.
    if (this.speaker !== ws || !this.isSpeaking) return;
    this.isSpeaking = false;
    this.stats.logEvent('SPEAK_FINISHED', ws.user.uid);
  }

  handleAdminKick(uid) {
    const client = this.findClientByUid(uid);
    if (!client || client === this.hostWs) return;
    this.bannedUids.set(uid, client.user);
    this.broadcastBannedList();
    this.send(client, { type: 'system-error', payload: 'You have been kicked by the lecturer.' });
    this.handleDisconnect(client);
    client.close();
  }
}

WebSocketService.roleOf = roleOf;
WebSocketService.isLecturer = isLecturer;
module.exports = WebSocketService;
