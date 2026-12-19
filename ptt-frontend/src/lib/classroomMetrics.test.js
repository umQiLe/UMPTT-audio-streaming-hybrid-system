import { describe, expect, it } from "vitest";
import { classroomMetrics } from "./classroomMetrics";

describe("classroom chart data", () => {
  it("keeps zero different from no measurement", () => {
    expect(classroomMetrics().latestMetrics).toEqual({ latency: null, audioLatency: null, jitter: null });
    const measured = classroomMetrics({
      latencySamples: [{ timestamp: 0, rtt: 0 }],
      webrtcSamples: [{ timestamp: 50, rtt: 0, jitter: 0 }],
    });
    expect(measured.latestMetrics).toEqual({ latency: 0, audioLatency: 0, jitter: 0 });
  });

  it("orders minute buckets and keeps actual jitter across an event-only minute", () => {
    const data = classroomMetrics({
      events: [
        { timestamp: 121000, type: "SPEAK_GRANTED" },
        { timestamp: 61000, type: "REQUEST_TO_SPEAK" },
        { timestamp: 62000, type: "REQUEST_CANCELLED" },
      ],
      latencySamples: [{ timestamp: 59000, rtt: 10 }, { timestamp: 0, rtt: 20 }],
      webrtcSamples: [{ timestamp: 61000, rtt: 92, jitter: 4 }, { timestamp: 62000, jitter: 1.2 }],
    });
    expect(data.lineData.map(({ requests, grants }) => [requests, grants])).toEqual([[0, 0], [1, 0], [0, 1]]);
    expect(data.areaData).toMatchObject([{ desktop: 15, mobile: 20 }]);
    expect(data.audioData).toMatchObject([{ avg: 92, max: 92 }]);
    expect(data.latestMetrics).toEqual({ latency: 15, audioLatency: 92, jitter: 4 });
  });

  it("preserves independent partial samples and skips invalid timestamps", () => {
    const data = classroomMetrics({
      events: [{ timestamp: NaN }, {}, null],
      latencySamples: [{ timestamp: 1e30, rtt: 15 }, { timestamp: 0, rtt: -1 }],
      webrtcSamples: [{ timestamp: 0, rtt: 1.25 }, { timestamp: 61000, jitter: 0.0124 }, null],
    });
    expect(data.latestMetrics).toEqual({ latency: null, audioLatency: 1.3, jitter: 0.012 });
    expect(data.lineData).toHaveLength(2);
  });
});
