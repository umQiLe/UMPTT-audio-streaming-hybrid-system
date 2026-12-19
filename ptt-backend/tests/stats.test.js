// The application storage adapter must never open a file in this test suite.
jest.mock('node:fs', () => { throw new Error('Expected an in-memory room'); });
jest.mock('pdfkit', () => jest.fn());

const { StatsService } = require('../src/services/statsService');
const report = require('../src/services/reportService');

const ada = { uid: 'ada', name: 'Ada', email: 'ada@example.test' };
const lin = { uid: 'lin', name: 'Lin', email: 'lin@example.test' };

describe('Statistics snapshots with a simulated storage adapter', () => {
    let saved, store, log;
    const create = () => new StatsService({ createStore: () => store, now: () => Date.now() });

    beforeEach(() => {
        jest.useFakeTimers({ now: 1000 });
        saved = { sessions: [] };
        store = {
            read: jest.fn(() => structuredClone(saved)),
            write: jest.fn(value => { saved = structuredClone(value); })
        };
        log = jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.useRealTimers();
        log.mockRestore();
    });

    test('writes the initial room immediately, batches activity and flushes once on close', () => {
        const room = create();
        expect(store.read).not.toHaveBeenCalled();
        const id = room.startSession('lecturer');
        expect(saved.sessions[0].sessionId).toBe(id);
        room.addUser(ada);
        room.addLatencySample('ada', 12);
        jest.advanceTimersByTime(4999);
        expect(store.write).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(1);
        expect(saved.sessions[0].users.ada.name).toBe('Ada');
        expect(saved.sessions[0].latencySamples[0].rtt).toBe(12);
        expect(store.write).toHaveBeenCalledTimes(2);
        room.addUser(lin);
        room.endSession();
        jest.advanceTimersByTime(5000);
        expect(store.write).toHaveBeenCalledTimes(3);
        expect(saved.sessions[0].endTime).toBe(new Date(6000).toISOString());
        const reopened = create();
        expect(reopened.startSession('lecturer')).toBe(id);
        expect(reopened.getSessionStats().totalUsers).toBe(2);
        expect(saved.sessions[0].endTime).toBeNull();
        expect(log).not.toHaveBeenCalled();
    });

    test('an unreadable snapshot stays untouched while the new room runs in memory', () => {
        store.read.mockReturnValue({ sessions: [null] });
        const room = create();
        room.startSession('lecturer');
        room.addUser(ada);
        jest.advanceTimersByTime(10000);
        expect(room.getSessionStats().totalUsers).toBe(1);
        room.endSession();
        expect(store.write).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledTimes(1);
    });

    test('a failed save preserves measurements and a later successful write contains them', () => {
        const room = create();
        room.startSession('lecturer');
        store.write.mockImplementationOnce(() => { throw new Error('Storage busy'); });
        room.addUser(ada);
        jest.advanceTimersByTime(5000);
        expect(room.getSessionStats().totalUsers).toBe(1);
        expect(saved.sessions[0].users.ada).toBeUndefined();
        expect(log).toHaveBeenCalledTimes(1);
        room.endSession();
        expect(saved.sessions[0].users.ada.name).toBe('Ada');
    });
});

describe('Session statistics with a deterministic clock', () => {
    let now, stats, id;
    beforeEach(() => {
        now = 0;
        stats = new StatsService({ persist: false, now: () => now });
        id = stats.startSession('lecturer');
    });

    test('keeps original attendance and start time on a quick refresh', () => {
        stats.addUser(ada);
        const first = stats.getSessionStart();
        now = 1500;
        stats.endSession();
        expect(stats.getSessionStats()).toBeNull();
        expect(stats.getSessionStart()).toBeNull();
        expect(stats.getSessionOwner(id)).toBe('lecturer');
        expect(stats.getSessionStats(id).endTime).toBe(new Date(now).toISOString());
        now += 9999;
        expect(stats.startOrResumeSession('lecturer')).toBe(id);
        stats.addUser(ada);
        expect(stats.getSessionStart()).toBe(first);
        expect(stats.getSessionStats()).toMatchObject({
            totalUsers: 1, endTime: null, events: [{ type: 'JOIN', uid: ada.uid, timestamp: 0 }]
        });
    });

    test.each([['lecturer', 10000], ['new-lecturer', 1]])(
        'starts a fresh session for %s after %i ms without exposing the last room',
        (lecturer, delay) => {
            stats.addUser(ada);
            stats.endSession();
            now += delay;
            expect(stats.startOrResumeSession(lecturer)).not.toBe(id);
            expect(stats.getSessionOwner(id)).toBeNull();
            expect(stats.getSessionStats(id)).toBeNull();
            expect(stats.getSessionOwner()).toBe(lecturer);
            expect(stats.getSessionStats().totalUsers).toBe(0);
        }
    );

    test('distinguishes an active room from an unfinished snapshot left by a previous process', () => {
        stats.addUser(ada);
        stats.logEvent('SPEAK_PULSE', ada.uid);
        expect(stats.startOrResumeSession('lecturer')).toBe(id);
        const restarted = new StatsService({ persist: false, now: () => now });
        restarted.db = JSON.parse(JSON.stringify(stats.db));
        now += 3600000;
        expect(restarted.startOrResumeSession('lecturer')).not.toBe(id);
        expect(restarted.getSessionStats()).toMatchObject({
            startTime: new Date(now).toISOString(),
            totalUsers: 0,
            avgSpeakingDuration: '0.0',
            events: []
        });
    });

    test('times distinct utterances, including zero timestamps and an interrupted utterance', () => {
        stats.addUser(ada);
        stats.addUser(lin);
        stats.logEvent('SPEAK_PULSE', 'ada');
        now = 500;
        stats.logEvent('SPEAK_PULSE', 'ada'); // duplicate notification
        stats.logEvent('SPEAK_PULSE', 'not-in-roster');
        now = 2000;
        stats.logEvent('SPEAK_FINISHED', 'ada');
        stats.logEvent('FLOOR_RELEASED', 'ada');
        now = 3500;
        stats.logEvent('SPEAK_PULSE', 'ada');
        now = 4500;
        const expectation = {
            totalUsers: 2, activeUsers: 1, participationRate: '50.0', avgSpeakingDuration: '1.5',
            studentPerformance: [
                { uid: 'ada', speakCount: 2, totalDuration: '3.0', engagementScore: 13 },
                { uid: 'lin', speakCount: 0, totalDuration: '0.0' }
            ]
        };
        expect(stats.getSessionStats()).toMatchObject(expectation);
        stats.endSession();
        now += 20000;
        expect(stats.getSessionStats(id)).toMatchObject(expectation);
    });

    test('counts each pending request once and excludes unrequested invitations from conversions', () => {
        stats.addUser(ada);
        stats.addUser(lin);
        stats.logEvent('REQUEST_TO_SPEAK', ada.uid);
        stats.logEvent('REQUEST_TO_SPEAK', ada.uid);
        stats.logEvent('REQUEST_CANCELLED', ada.uid);
        stats.logEvent('SPEAK_GRANTED', ada.uid);
        stats.logEvent('REQUEST_TO_SPEAK', lin.uid);
        stats.logEvent('SPEAK_GRANTED', lin.uid);
        stats.logEvent('SPEAK_GRANTED', lin.uid);
        expect(stats.getSessionStats().dropOffRate).toBe('50.0');
    });

    test('accepts finite partial measurements, including zero, and ignores invalid data', () => {
        expect(stats.getSessionStats()).toMatchObject({ avgAudioLatency: null, maxJitter: null });
        stats.addLatencySample(ada.uid, 0);
        stats.addLatencySample(ada.uid, -3);
        stats.addWebRTCSample(ada.uid, { uid: 'other', rtt: 0, jitter: '40' });
        expect(stats.getSessionStats()).toMatchObject({ avgAudioLatency: '0.0', maxJitter: null });
        stats.addWebRTCSample(ada.uid, { jitter: 0 });
        expect(stats.getSessionStats().maxJitter).toBe('0.000');
        stats.addWebRTCSample(ada.uid, { rtt: 50, jitter: 4, packetLoss: 0 });
        stats.addWebRTCSample(ada.uid, { rtt: Infinity, jitter: NaN, packetLoss: -1 });
        stats.addWebRTCSample(ada.uid, null);
        const result = stats.getSessionStats();
        expect(result.avgAudioLatency).toBe('25.0');
        expect(result.maxJitter).toBe('4.000');
        expect(result.latencySamples).toEqual([{ uid: 'ada', rtt: 0, timestamp: 0 }]);
        expect(result.webrtcSamples).toEqual([
            { uid: 'ada', rtt: 0, timestamp: 0 },
            { uid: 'ada', jitter: 0, timestamp: 0 },
            { uid: 'ada', rtt: 50, jitter: 4, packetLoss: 0, timestamp: 0 }
        ]);
    });

    test('reports missing measurements and a silent room without inventing results', () => {
        const empty = stats.getSessionStats();
        expect(report._generateInsights(empty)[0].type).toBe('neutral');
        expect(report._calculateStability(empty)).toBe('N/A');
        expect(report._generateTechInsights(empty).map(item => item.type)).toEqual(['neutral', 'neutral']);
        stats.addUser(ada);
        stats.addWebRTCSample(ada.uid, { jitter: 43 });
        const waiting = stats.getSessionStats();
        expect(report._calculateStability(waiting)).toBe('N/A');
        expect(report._generateTechInsights(waiting).map(item => item.type)).toEqual(['neutral', 'negative']);
        expect(report._generateInsights(waiting).some(item => item.title === 'Top Contributor')).toBe(false);
    });

    test('identifies the longest speaker separately from the highest engagement score', () => {
        const insights = report._generateInsights({
            participationRate: '100.0',
            studentPerformance: [
                { name: 'Ada', speakCount: 10, totalDuration: '1.0', engagementScore: 51 },
                { name: 'Lin', speakCount: 1, totalDuration: '9.0', engagementScore: 14 }
            ]
        });
        expect(insights.find(item => item.title === 'Dominant Speaker').description).toContain('Lin contributed 90.0%');
        expect(insights.find(item => item.title === 'Top Contributor').description).toContain('Ada');
    });
});
