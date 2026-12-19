const { randomUUID } = require('node:crypto');

const RESUME_WINDOW_MS = 10_000;
const SAVE_INTERVAL_MS = 5_000;
const isMeasurement = value => Number.isFinite(value) && value >= 0;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Persistence is deliberately lazy. Importing the module or constructing a
// memory-only room must not open, create or check any production data files.
function fileStore() {
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = path.join(__dirname, '..', '..', 'data');
    const file = path.join(dir, 'sessions.json');
    return {
        read() {
            try {
                return JSON.parse(fs.readFileSync(file, 'utf8'));
            } catch (error) {
                if (error.code === 'ENOENT') return { sessions: [] };
                throw error;
            }
        },
        write(db) {
            fs.mkdirSync(dir, { recursive: true });
            // Replace the file only after a complete snapshot has been written.
            const temporary = path.join(dir, 'sessions-' + randomUUID() + '.tmp');
            try {
                fs.writeFileSync(temporary, JSON.stringify(db), { flag: 'wx', mode: 0o600 });
                fs.renameSync(temporary, file);
            } catch (error) {
                if (error.code !== 'EEXIST') fs.rmSync(temporary, { force: true });
                throw error;
            }
        }
    };
}

class StatsService {
    constructor({ persist = true, now = Date.now, createStore = fileStore } = {}) {
        this.now = now;
        this.currentSessionId = null;
        this.db = { sessions: [] };
        this.persist = persist;
        this.createStore = createStore;
        this.store = null;
        this.saveTimer = null;
    }

    _load() {
        if (!this.persist || this.store) return;
        try {
            const store = this.createStore();
            const db = store.read();
            if (!Array.isArray(db?.sessions)) throw new Error('Invalid session data');
            for (const session of db.sessions) {
                if (!isObject(session) || !isObject(session.users) || !Array.isArray(session.events)) {
                    throw new Error('Invalid session');
                }
                session.users = Object.assign(Object.create(null), session.users);
                for (const key of ['latencySamples', 'webrtcSamples']) {
                    if (!Array.isArray(session[key])) session[key] = [];
                }
            }
            this.store = store;
            this.db = db;
        } catch {
            // Do not overwrite unreadable data with an empty room.
            this.persist = false;
            console.error('[Stats] Could not read saved statistics. This room will use memory only.');
        }
    }

    _scheduleSave() {
        if (!this.store || this.saveTimer) return;
        this.saveTimer = setTimeout(() => this._save(), SAVE_INTERVAL_MS);
        this.saveTimer.unref?.();
    }

    _save() {
        if (!this.store) return;
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
        try {
            this.store.write(this.db);
        } catch {
            console.error('[Stats] Could not save statistics. Current measurements remain in memory.');
        }
    }

    _session(id = this.currentSessionId) {
        if (!id) return null;
        this._load();
        return this.db.sessions.find(session => session.sessionId === id) || null;
    }

    getSessionOwner(sessionId = this.currentSessionId) {
        return this._session(sessionId)?.lecturerId || null;
    }

    getSessionStart() {
        return this._session()?.startTime || null;
    }

    startSession(lecturerId) {
        return this.startOrResumeSession(lecturerId);
    }

    startOrResumeSession(lecturerId) {
        if (typeof lecturerId !== 'string' || !lecturerId.trim()) throw new TypeError('Lecturer ID is required');
        this._load();
        const now = this.now();
        const previous = this.db.sessions.at(-1);
        if (previous?.lecturerId === lecturerId) {
            // An open record without a live owner in this process was left
            // behind by a shutdown. It must not become the next class.
            if (this.currentSessionId && previous.sessionId === this.currentSessionId) return this.currentSessionId;
            const age = now - Date.parse(previous.endTime);
            if (previous.endTime && age >= 0 && age < RESUME_WINDOW_MS) {
                previous.endTime = null;
                this.currentSessionId = previous.sessionId;
                this._save();
                return this.currentSessionId;
            }
        }

        const startTime = new Date(now).toISOString();
        const session = {
            sessionId: randomUUID(),
            lecturerId,
            startTime,
            endTime: null,
            users: Object.create(null),
            events: [],
            latencySamples: [],
            webrtcSamples: [],
            createdAt: startTime
        };
        // Preserve the existing current-session-only retention policy.
        this.db.sessions = [session];
        this.currentSessionId = session.sessionId;
        this._save();
        return this.currentSessionId;
    }

    endSession() {
        const session = this._session();
        if (!session) return;
        session.endTime = new Date(this.now()).toISOString();
        this.currentSessionId = null;
        this._save();
    }

    addUser(user) {
        const session = this._session();
        if (!session || !user?.uid || Object.hasOwn(session.users, user.uid)) return;
        const timestamp = this.now();
        session.users[user.uid] = {
            name: user.name,
            email: user.email,
            joinedAt: new Date(timestamp).toISOString()
        };
        session.events.push({ type: 'JOIN', uid: user.uid, timestamp });
        this._scheduleSave();
    }

    logEvent(type, uid, data = {}) {
        const session = this._session();
        if (!session || !uid || !type) return;
        session.events.push({ ...data, type, uid, timestamp: this.now() });
        this._scheduleSave();
    }

    addLatencySample(uid, rtt) {
        const session = this._session();
        if (!session || !uid || !isMeasurement(rtt)) return;
        session.latencySamples.push({ uid, rtt, timestamp: this.now() });
        this._scheduleSave();
    }

    addWebRTCSample(uid, stats) {
        const session = this._session();
        if (!session || !uid || !isObject(stats)) return;
        const measurements = {};
        for (const field of ['rtt', 'jitter', 'packetLoss']) {
            if (isMeasurement(stats[field])) measurements[field] = stats[field];
        }
        if (Object.keys(measurements).length === 0) return;
        session.webrtcSamples.push({ uid, ...measurements, timestamp: this.now() });
        this._scheduleSave();
    }

    getSessionStats(sessionId = this.currentSessionId) {
        const session = this._session(sessionId);
        return session ? this.calculateMetrics(session) : null;
    }

    calculateMetrics(data) {
        const { users = {}, events = [], latencySamples = [], webrtcSamples = [] } = data;
        const userIds = Object.keys(users);
        const speakers = new Map();
        const starts = new Map();
        const pending = new Set();
        let totalRequests = 0;
        let totalGrants = 0;

        function finish(uid, timestamp) {
            if (!starts.has(uid) || !Number.isFinite(timestamp)) return;
            const seconds = Math.max(0, timestamp - starts.get(uid)) / 1000;
            speakers.get(uid).duration += seconds;
            starts.delete(uid);
        }

        for (const event of events) {
            if (!event || !Object.hasOwn(users, event.uid)) continue;
            const { type, uid, timestamp } = event;
            switch (type) {
                case 'REQUEST_TO_SPEAK':
                    if (!pending.has(uid)) totalRequests++;
                    pending.add(uid);
                    break;
                case 'REQUEST_CANCELLED':
                case 'REQUEST_REMOVED':
                    pending.delete(uid);
                    break;
                case 'SPEAK_GRANTED':
                    // Direct invitations have no request and cannot reduce drop-off.
                    if (pending.delete(uid)) totalGrants++;
                    break;
                case 'SPEAK_PULSE':
                    if (starts.has(uid) || !Number.isFinite(timestamp)) break;
                    if (!speakers.has(uid)) speakers.set(uid, { count: 0, duration: 0, data: users[uid] });
                    speakers.get(uid).count++;
                    starts.set(uid, timestamp);
                    break;
                case 'SPEAK_FINISHED':
                case 'FLOOR_RELEASED':
                    finish(uid, timestamp);
                    break;
            }
        }

        const until = data.endTime ? Date.parse(data.endTime) : this.now();
        for (const uid of starts.keys()) finish(uid, until);

        const contributions = [...speakers.values()].sort((a, b) => b.duration - a.duration);
        const totalDuration = contributions.reduce((sum, row) => sum + row.duration, 0);
        const totalSpeaks = contributions.reduce((sum, row) => sum + row.count, 0);
        const studentPerformance = userIds.map(uid => {
            const { count, duration } = speakers.get(uid) || { count: 0, duration: 0 };
            return {
                uid,
                name: users[uid]?.name || 'Unknown',
                email: users[uid]?.email || '-',
                speakCount: count,
                totalDuration: duration.toFixed(1),
                avgDuration: count ? (duration / count).toFixed(1) : '0.0',
                engagementScore: Math.round(count * 5 + duration)
            };
        }).sort((a, b) => b.engagementScore - a.engagementScore);

        // Both measurements are milliseconds. Missing samples must not look like
        // a perfect network, and a measured round trip of zero is still a sample.
        let meanRtt = 0;
        let rttCount = 0;
        let maxJitter = null;
        for (const sample of webrtcSamples) {
            if (isMeasurement(sample?.rtt)) meanRtt += (sample.rtt - meanRtt) / ++rttCount;
            if (isMeasurement(sample?.jitter)) maxJitter = Math.max(maxJitter ?? 0, sample.jitter);
        }
        return {
            sessionId: data.sessionId,
            startTime: data.startTime,
            endTime: data.endTime,
            totalUsers: userIds.length,
            activeUsers: speakers.size,
            participationRate: (userIds.length ? speakers.size / userIds.length * 100 : 0).toFixed(1),
            avgSpeakingDuration: (totalSpeaks ? totalDuration / totalSpeaks : 0).toFixed(1),
            dropOffRate: (totalRequests ? (totalRequests - totalGrants) / totalRequests * 100 : 0).toFixed(1),
            topContributors: contributions.slice(0, 5),
            studentPerformance,
            ghostUsers: userIds.filter(uid => !speakers.has(uid)).map(uid => users[uid]),
            events,
            latencySamples,
            webrtcSamples,
            avgAudioLatency: rttCount ? meanRtt.toFixed(1) : null,
            maxJitter: maxJitter === null ? null : maxJitter.toFixed(3)
        };
    }
}

module.exports = new StatsService();
module.exports.StatsService = StatsService;
