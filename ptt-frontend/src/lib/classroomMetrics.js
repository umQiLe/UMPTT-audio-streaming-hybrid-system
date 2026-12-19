const measured = (value) => Number.isFinite(value) && value >= 0;
const round = (value) => Math.round(value * 10) / 10;

// Keep gaps distinct from measured zeroes. A new minute with only room events
// must not overwrite the latest available sample of a different metric.
export function classroomMetrics({ events = [], latencySamples = [], webrtcSamples = [] } = {}) {
  const minutes = new Map();
  const bucket = (time) => {
    if (!Number.isFinite(time) || !Number.isFinite(new Date(time).getTime())) return null;
    const minute = Math.floor(time / 60000) * 60000;
    if (!minutes.has(minute)) {
      minutes.set(minute, {
        date: new Date(minute).toISOString(),
        requests: 0, grants: 0,
        networkSum: 0, networkCount: 0, peakNetwork: 0,
        audioSum: 0, audioCount: 0, peakAudio: 0,
        jitter: null,
      });
    }
    return minutes.get(minute);
  };

  for (const event of events) {
    const point = bucket(event?.timestamp);
    if (!point) continue;
    if (event.type === "REQUEST_TO_SPEAK") point.requests++;
    if (event.type === "SPEAK_GRANTED") point.grants++;
  }
  for (const sample of latencySamples) {
    if (!measured(sample?.rtt)) continue;
    const point = bucket(sample.timestamp);
    if (!point) continue;
    point.networkSum += sample.rtt;
    point.networkCount++;
    point.peakNetwork = Math.max(point.peakNetwork, sample.rtt);
  }
  for (const sample of webrtcSamples) {
    const point = bucket(sample?.timestamp);
    if (!point) continue;
    if (measured(sample.rtt)) {
      point.audioSum += sample.rtt;
      point.audioCount++;
      point.peakAudio = Math.max(point.peakAudio, sample.rtt);
    }
    if (measured(sample.jitter)) point.jitter = Math.max(point.jitter ?? 0, sample.jitter);
  }

  const latestMetrics = { latency: null, audioLatency: null, jitter: null };
  const lineData = [], areaData = [], audioData = [];
  for (const key of [...minutes.keys()].sort((a, b) => a - b)) {
    const m = minutes.get(key);
    lineData.push({ date: m.date, requests: m.requests, grants: m.grants });
    if (m.networkCount) {
      latestMetrics.latency = round(m.networkSum / m.networkCount);
      areaData.push({ date: m.date, desktop: latestMetrics.latency, mobile: round(m.peakNetwork) });
    }
    if (m.audioCount) {
      latestMetrics.audioLatency = round(m.audioSum / m.audioCount);
      audioData.push({ date: m.date, avg: latestMetrics.audioLatency, max: round(m.peakAudio) });
    }
    if (m.jitter !== null) latestMetrics.jitter = Math.round(m.jitter * 1000) / 1000;
  }
  return { lineData, areaData, audioData, latestMetrics };
}
