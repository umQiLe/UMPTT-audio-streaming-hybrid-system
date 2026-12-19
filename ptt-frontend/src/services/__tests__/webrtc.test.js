// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeAllConnections,
  handleWebRTCSignal,
  initHostMode,
  initStudentConnection,
  removePeer,
  setMicState,
  setStreamCallbacks,
} from "../webrtc";
import { sendSocketMessage } from "../socket";

vi.mock("../socket", () => ({ sendSocketMessage: vi.fn() }));

const offer = { type: "offer", sdp: "example-offer" };
const answer = { type: "answer", sdp: "example-answer" };
const early = { candidate: "first" };
const later = { candidate: "next" };

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function makeStream() {
  // Both accessors must expose the same track so mute and stop are observable.
  const track = { enabled: true, readyState: "live" };
  track.stop = vi.fn(() => { track.readyState = "ended"; });
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
}

const contexts = [];
const peers = [];
const ports = [];
const capture = vi.fn();
const loadWorklet = vi.fn();
const createOffer = vi.fn();
const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
let raw;

class AudioContextStub {
  constructor() {
    contexts.push(this);
  }
  state = "suspended";
  audioWorklet = { addModule: loadWorklet };
  resume = vi.fn(async () => { this.state = "running"; });
  close = vi.fn(async () => { this.state = "closed"; });
  createBiquadFilter() { return { ...node(), frequency: {} }; }
  createGain() { return { ...node(), gain: {} }; }
  createMediaStreamSource() { return node(); }
  createMediaStreamDestination() {
    this.output = makeStream();
    return { ...node(), stream: this.output };
  }
  createAnalyser() {
    return { ...node(), frequencyBinCount: 32, getByteFrequencyData: (bins) => bins.fill(4) };
  }
}

class PeerStub {
  constructor() {
    peers.push(this);
  }
  connectionState = "new";
  addTrack = vi.fn();
  createOffer = createOffer;
  createAnswer = vi.fn().mockResolvedValue(answer);
  setLocalDescription = vi.fn().mockResolvedValue(undefined);
  setRemoteDescription = vi.fn().mockResolvedValue(undefined);
  addIceCandidate = vi.fn().mockResolvedValue(undefined);
  getStats = vi.fn();
  close = vi.fn(() => { this.connectionState = "closed"; });
}

beforeEach(() => {
  vi.useFakeTimers();
  contexts.length = peers.length = ports.length = 0;
  raw = makeStream();
  capture.mockReset().mockResolvedValue(raw);
  loadWorklet.mockReset().mockResolvedValue(undefined);
  createOffer.mockReset().mockResolvedValue(offer);
  sendSocketMessage.mockReset().mockReturnValue(true);
  vi.stubGlobal("window", { AudioContext: AudioContextStub });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: capture } });
  vi.stubGlobal("RTCPeerConnection", PeerStub);
  vi.stubGlobal("AudioWorkletNode", class {
    constructor() {
      this.port = { onmessage: null, close: vi.fn() };
      ports.push(this.port);
    }
    connect = vi.fn();
  });
  vi.stubGlobal("requestAnimationFrame", vi.fn().mockReturnValue(31));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  setStreamCallbacks(null, null, null);
  closeAllConnections();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function connectStudent(uid = "a", options) {
  const task = initStudentConnection(uid, options);
  await vi.advanceTimersByTimeAsync(0);
  const pc = peers.at(-1);
  await handleWebRTCSignal("webrtc-answer", answer);
  pc.connectionState = "connected";
  pc.onconnectionstatechange();
  return task;
}

describe("student audio lifecycle", () => {
  it("stays muted without a remote connection, then times out and releases resources", async () => {
    const onNegotiating = vi.fn();
    const setup = initStudentConnection("a", { onNegotiating });
    const rejection = expect(setup).rejects.toMatchObject({ name: "NetworkError" });
    await vi.advanceTimersByTimeAsync(0);
    expect(onNegotiating).toHaveBeenCalledOnce();
    expect(setMicState(true)).toBe(false);
    expect(contexts[0].output.track.enabled).toBe(false);
    await vi.advanceTimersByTimeAsync(15000);
    await rejection;
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settles pending negotiation on teardown without waiting for the deadline", async () => {
    const setup = initStudentConnection("a");
    await vi.advanceTimersByTimeAsync(0);
    closeAllConnections();
    await expect(setup).rejects.toMatchObject({ name: "AbortError" });
    expect(peers[0].onconnectionstatechange).toBeNull();
    expect(peers[0].oniceconnectionstatechange).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes a failed active transport and ignores late events after retry", async () => {
    const onFailure = vi.fn();
    await connectStudent("a", { onFailure });
    expect(setMicState(true)).toBe(true);
    const first = peers[0];
    const previousCheck = first.onconnectionstatechange;
    first.iceConnectionState = "disconnected";
    first.oniceconnectionstatechange();
    expect(onFailure).toHaveBeenCalledOnce();
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(contexts[0].output.track.stop).toHaveBeenCalledOnce();
    expect(setMicState(true)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    capture.mockResolvedValueOnce(makeStream());
    await connectStudent("a", { onFailure });
    previousCheck();
    expect(onFailure).toHaveBeenCalledOnce();
    expect(contexts[1].output.track.enabled).toBe(false);
    expect(setMicState(true)).toBe(true);
  });

  it("uses the ICE transport when the browser lacks a connectionState property", async () => {
    const setup = initStudentConnection("a");
    await vi.advanceTimersByTimeAsync(0);
    await handleWebRTCSignal("webrtc-answer", answer);
    const pc = peers[0];
    delete pc.connectionState;
    pc.iceConnectionState = "completed";
    pc.oniceconnectionstatechange();
    await expect(setup).resolves.toBe(raw);
    expect(setMicState(true)).toBe(true);
  });

  it("acquires once, sends only the initially muted output and releases both tracks on leave", async () => {
    expect(setMicState(true)).toBe(false);
    await expect(connectStudent()).resolves.toBe(raw);
    const { output } = contexts[0];
    expect(capture).toHaveBeenCalledOnce();
    expect(loadWorklet).toHaveBeenCalledWith("/vad-processor.js");
    expect(peers[0].addTrack.mock.calls).toEqual([[output.track, output]]);
    expect(raw.track.enabled).toBe(false);
    expect(output.track.enabled).toBe(false);
    expect(peers[0].setLocalDescription).toHaveBeenCalledWith(offer);
    expect(sendSocketMessage).toHaveBeenCalledWith("webrtc-offer", offer);
    expect(setMicState(true)).toBe(true);
    expect(raw.track.enabled).toBe(true);
    expect(output.track.enabled).toBe(true);
    expect(contexts[0].resume).toHaveBeenCalledOnce();
    expect(setMicState(false)).toBe(true);
    expect(raw.track.enabled).toBe(false);
    expect(output.track.enabled).toBe(false);

    const meter = vi.fn();
    setStreamCallbacks(null, null, meter);
    const post = ports[0].onmessage;
    const reading = { volume: 0.04, threshold: 0.02, isOpen: true };
    post({ data: reading });
    closeAllConnections();
    closeAllConnections();
    post({ data: reading });
    expect(meter.mock.calls).toEqual([["me", reading]]);
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(output.track.stop).toHaveBeenCalledOnce();
    expect(contexts[0].close).toHaveBeenCalledOnce();
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(setMicState(true)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not report an unplugged microphone as active", async () => {
    await connectStudent();
    setMicState(true);
    raw.track.readyState = "ended";
    expect(setMicState(true)).toBe(false);
    expect(contexts[0].output.track.enabled).toBe(false);
  });

  it("propagates a denied permission request and cleans up its context", async () => {
    const denied = new DOMException("Permission denied", "NotAllowedError");
    capture.mockRejectedValueOnce(denied);
    await expect(initStudentConnection("a")).rejects.toBe(denied);
    expect(contexts[0].close).toHaveBeenCalledOnce();
    expect(peers).toHaveLength(0);
  });

  it("does not prompt for a microphone if the browser cannot start a worklet", async () => {
    const unsupported = new Error("Audio worklets unavailable");
    loadWorklet.mockImplementationOnce(() => { throw unsupported; });
    await expect(initStudentConnection("a")).rejects.toBe(unsupported);
    expect(capture).not.toHaveBeenCalled();
    expect(contexts[0].close).toHaveBeenCalledOnce();
  });

  it("stops a raw stream that resolves after worklet setup failed", async () => {
    const mic = deferred();
    capture.mockReturnValueOnce(mic.promise);
    const error = new Error("Worklet unavailable");
    loadWorklet.mockRejectedValueOnce(error);
    await expect(initStudentConnection("a")).rejects.toBe(error);
    mic.resolve(raw);
    await mic.promise;
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(sendSocketMessage).not.toHaveBeenCalled();
  });

  it("discards a late permission result without tearing down a replacement connection", async () => {
    const mic = deferred();
    const late = makeStream();
    capture.mockReturnValueOnce(mic.promise);
    const stale = initStudentConnection("a");
    closeAllConnections();
    await connectStudent("b");
    mic.resolve(late);
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    expect(late.track.stop).toHaveBeenCalledOnce();
    expect(raw.track.stop).not.toHaveBeenCalled();
    expect(peers).toHaveLength(1);
    expect(peers[0].close).not.toHaveBeenCalled();
    expect(setMicState(true)).toBe(true);
  });

  it("does not send an old offer after switching roles", async () => {
    const pending = deferred();
    createOffer.mockReturnValueOnce(pending.promise);
    const stale = initStudentConnection("a");
    await vi.advanceTimersByTimeAsync(0);
    expect(createOffer).toHaveBeenCalledOnce();
    initHostMode();
    pending.resolve(offer);
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    expect(peers[0].setLocalDescription).not.toHaveBeenCalled();
    expect(sendSocketMessage).not.toHaveBeenCalled();
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(contexts[0].output.track.stop).toHaveBeenCalledOnce();
  });

  it("tears down the graph when signaling is already closed", async () => {
    sendSocketMessage.mockReturnValueOnce(false);
    await expect(initStudentConnection("a")).rejects.toThrow(/connection closed/i);
    expect(raw.track.stop).toHaveBeenCalledOnce();
    expect(contexts[0].output.track.stop).toHaveBeenCalledOnce();
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("negotiation and participant changes", () => {
  it("flushes student ICE only after the remote answer is installed", async () => {
    const task = initStudentConnection("a");
    await vi.advanceTimersByTimeAsync(0);
    const pc = peers[0];
    await handleWebRTCSignal("webrtc-ice-candidate", early);
    expect(pc.addIceCandidate).not.toHaveBeenCalled();
    await handleWebRTCSignal("webrtc-answer", answer);
    await handleWebRTCSignal("webrtc-ice-candidate", later);
    expect(pc.setRemoteDescription).toHaveBeenCalledWith(answer);
    expect(pc.addIceCandidate.mock.calls).toEqual([[early], [later]]);
    expect(setMicState(true)).toBe(false);
    pc.connectionState = "connected";
    pc.onconnectionstatechange();
    await expect(task).resolves.toBe(raw);
  });

  it("queues early host ICE per student and forgets departed participants", async () => {
    initHostMode();
    await handleWebRTCSignal("webrtc-ice-candidate", early, "a");
    await handleWebRTCSignal("webrtc-ice-candidate", later, "b");
    removePeer("b");
    const negotiating = handleWebRTCSignal("webrtc-offer", offer, "a");
    await handleWebRTCSignal("webrtc-ice-candidate", later, "a");
    await negotiating;
    await handleWebRTCSignal("webrtc-offer", offer, "b");
    expect(peers[0].addIceCandidate.mock.calls).toEqual([[early], [later]]);
    expect(peers[1].addIceCandidate).not.toHaveBeenCalled();
    expect(sendSocketMessage).toHaveBeenCalledWith("webrtc-answer", { sdp: answer, targetUid: "a" });
    peers[0].onicecandidate({ candidate: later });
    expect(sendSocketMessage).toHaveBeenCalledWith("webrtc-ice-candidate", { candidate: later, targetUid: "a" });
  });

  it("ignores stale answers and callbacks after a replacement offer", async () => {
    initHostMode();
    const added = vi.fn();
    setStreamCallbacks(added);
    const first = handleWebRTCSignal("webrtc-offer", offer, "a");
    const { onicecandidate, ontrack } = peers[0];
    await handleWebRTCSignal("webrtc-offer", offer, "a");
    await first;
    onicecandidate({ candidate: early });
    ontrack({ streams: [makeStream()] });
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(added).not.toHaveBeenCalled();
    expect(sendSocketMessage.mock.calls).toEqual([["webrtc-answer", { sdp: answer, targetUid: "a" }]]);
  });

  it("releases the host meter and notifies stream removal exactly once", async () => {
    initHostMode();
    const added = vi.fn(), removed = vi.fn(), volume = vi.fn();
    setStreamCallbacks(added, removed, volume);
    await handleWebRTCSignal("webrtc-offer", offer, "a");
    const stream = makeStream();
    peers[0].ontrack({ streams: [stream] });
    expect(added).toHaveBeenCalledWith("a", stream);
    expect(volume).toHaveBeenCalledWith("a", 8);
    const [oldFrame] = requestAnimationFrame.mock.calls[0];
    removePeer("a");
    removePeer("a");
    oldFrame();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(31);
    expect(volume).toHaveBeenCalledOnce();
    expect(removed.mock.calls).toEqual([["a"]]);
    expect(vi.getTimerCount()).toBe(0);
    closeAllConnections();
    expect(contexts[0].close).toHaveBeenCalledOnce();
  });
});

describe("WebRTC measurements", () => {
  it("meters only the lecturer's current speaker and samples the selected ICE path", async () => {
    let speaking = "a";
    const volume = vi.fn();
    setStreamCallbacks(null, null, volume, () => speaking);
    initHostMode();
    await handleWebRTCSignal("webrtc-offer", offer, "a");
    await handleWebRTCSignal("webrtc-offer", offer, "b");
    for (const pc of peers) {
      pc.connectionState = "connected";
      pc.ontrack({ streams: [makeStream()] });
    }
    expect(volume.mock.calls).toEqual([["a", 8]]);
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
    speaking = "b";
    requestAnimationFrame.mock.calls[0][0]();
    expect(volume.mock.calls).toEqual([["a", 8], ["b", 8]]);
    const pair = { type: "candidate-pair", state: "succeeded" };
    peers[1].getStats.mockResolvedValueOnce([
      { ...pair, id: "selected", currentRoundTripTime: 0.025 },
      { ...pair, id: "unused", currentRoundTripTime: 0.999 },
      { type: "transport", selectedCandidatePairId: "selected" },
    ]);
    sendSocketMessage.mockClear();
    await vi.advanceTimersByTimeAsync(2000);
    expect(peers[0].getStats).not.toHaveBeenCalled();
    expect(sendSocketMessage.mock.calls).toEqual([["webrtc-stats", { rtt: 25 }]]);
    speaking = null;
    requestAnimationFrame.mock.calls.at(-1)[0]();
    await vi.advanceTimersByTimeAsync(2000);
    expect(volume).toHaveBeenCalledTimes(2);
    expect(peers[1].getStats).toHaveBeenCalledOnce();
    closeAllConnections();
    expect(cancelAnimationFrame).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports only observed finite RTT or jitter in milliseconds, retaining real zeros", async () => {
    await connectStudent();
    const pair = { type: "candidate-pair", state: "succeeded" };
    const audio = { type: "inbound-rtp", kind: "audio" };
    peers[0].getStats
      .mockResolvedValueOnce([{ ...pair, currentRoundTripTime: NaN }, { ...audio, jitter: -1 }])
      .mockResolvedValueOnce([{ ...pair, currentRoundTripTime: 0.04 }, { ...audio, jitter: Infinity }])
      .mockResolvedValueOnce([{ ...pair, currentRoundTripTime: "0.1" }, { ...audio, jitter: 0 }])
      .mockResolvedValueOnce([{ ...pair, currentRoundTripTime: 0.02 }, { ...audio, type: "remote-inbound-rtp", jitter: 0.003 }]);
    sendSocketMessage.mockClear();
    await vi.advanceTimersByTimeAsync(8000);
    expect(sendSocketMessage.mock.calls).toEqual([
      ["webrtc-stats", { rtt: 40 }],
      ["webrtc-stats", { jitter: 0 }],
      ["webrtc-stats", { rtt: 20, jitter: 3 }],
    ]);
  });

  it("never forwards a measurement from an obsolete peer", async () => {
    await connectStudent();
    const pending = deferred();
    peers[0].getStats.mockReturnValueOnce(pending.promise);
    await vi.advanceTimersByTimeAsync(2000);
    expect(peers[0].getStats).toHaveBeenCalledOnce();
    closeAllConnections();
    pending.resolve([{ type: "inbound-rtp", kind: "audio", jitter: 0.05 }]);
    await pending.promise;
    expect(sendSocketMessage).toHaveBeenCalledOnce(); // Only the offer.
  });
});
