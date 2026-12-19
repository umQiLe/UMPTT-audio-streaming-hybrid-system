// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useLecturerSession } from "./useLecturerSession";
import { closeSocket, connectSocket, sendSocketMessage } from "../services/socket";
import {
  closeAllConnections, handleWebRTCSignal, removePeer, setStreamCallbacks,
} from "../services/webrtc";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), info: vi.fn() } }));
vi.mock("../services/socket", () => ({
  connectSocket: vi.fn(), closeSocket: vi.fn(), sendSocketMessage: vi.fn(),
}));
vi.mock("../services/webrtc", () => ({
  initHostMode: vi.fn(), closeAllConnections: vi.fn(), handleWebRTCSignal: vi.fn(),
  removePeer: vi.fn(), setStreamCallbacks: vi.fn(),
}));

const aya = { uid: "aya", name: "Aya" };
const ben = { uid: "ben", name: "Ben" };
const offer = { type: "offer", sdp: "fixture" };
const candidate = { candidate: "fixture" };
const startedAt = "2026-03-01T10:00:00Z";

function socket() {
  const [, receive, disconnect] = connectSocket.mock.calls.at(-1);
  return { receive, disconnect };
}

const emit = (type, payload, from) => act(() => socket().receive({ type, payload, from }));
const welcome = () => emit("system-welcome", { serverIP: "127.0.0.1" });
const status = (active) => emit("system-session-status", { active, startedAt });
const roster = (...participants) => emit("system-participant-list", { participants });

async function join() {
  const user = { uid: "lecturer", getIdToken: vi.fn(async () => "fixture") };
  const view = renderHook(() => useLecturerSession(user), { wrapper: StrictMode });
  await act(async () => {});
  expect(connectSocket).toHaveBeenCalledOnce();
  return view;
}

beforeEach(() => {
  vi.resetAllMocks();
  sendSocketMessage.mockReturnValue(true);
  handleWebRTCSignal.mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("lecturer registration", () => {
  it("waits for a status after registration, then allows moderation even after a recoverable error", async () => {
    const { result } = await join();
    status(false); // Initial server greeting, before registration.
    welcome();
    welcome();
    expect(result.current).toMatchObject({ status: "connecting", isConnected: false });
    act(() => result.current.handleToggle());
    expect(sendSocketMessage.mock.calls).toEqual([["register-as-host"]]);
    status(false);
    expect(result.current).toMatchObject({
      status: "paused", isConnected: true, isActive: false, sessionStartTime: Date.parse(startedAt),
    });
    emit("system-error", "Participant left.");
    expect(toast.error).toHaveBeenCalledWith("Participant left.");
    act(() => result.current.handleToggle());
    expect(sendSocketMessage).toHaveBeenLastCalledWith("admin-toggle-session", { active: true });
  });

  it.each(["before welcome", "before acknowledgement"])("preserves a denial %s after close", async (phase) => {
    const { result } = await join();
    const old = socket();
    if (phase === "before acknowledgement") welcome();
    const reason = "A lecturer is already in the session.";
    emit("system-error", reason);
    act(() => old.disconnect());
    expect(result.current).toMatchObject({ status: "offline", isConnected: false, error: reason });
  });

  it("times out if registration is never acknowledged", async () => {
    vi.useFakeTimers();
    const { result } = await join();
    welcome();
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current.status).toBe("offline");
    expect(result.current.error).toMatch(/too long|timed out/i);
  });

  it("reports a failed registration send immediately and ignores a late acknowledgement", async () => {
    const { result } = await join();
    sendSocketMessage.mockReturnValueOnce(false);
    welcome();
    status(true);
    expect(result.current.status).toBe("offline");
    expect(result.current.error).toMatch(/register|reconnect/i);
  });
});

describe("lecturer media", () => {
  it("accepts offers and ICE only from participants in the active room", async () => {
    await join();
    welcome();
    roster(aya);
    emit("webrtc-offer", offer, aya.uid);
    status(true);
    roster(aya);
    emit("webrtc-offer", offer, ben.uid);
    emit("webrtc-offer", offer, aya.uid);
    emit("webrtc-ice-candidate", candidate, aya.uid);
    roster(ben);
    expect(removePeer).toHaveBeenCalledWith(aya.uid);
    emit("webrtc-offer", offer, aya.uid);
    emit("webrtc-ice-candidate", candidate, aya.uid);
    status(false);
    emit("webrtc-offer", offer, ben.uid);
    emit("webrtc-ice-candidate", candidate, ben.uid);
    expect(handleWebRTCSignal.mock.calls).toEqual([
      ["webrtc-offer", offer, aya.uid], ["webrtc-ice-candidate", candidate, aya.uid],
    ]);
  });

  it("follows the current speaker for metering and clears the floor on pause", async () => {
    const { result } = await join();
    welcome();
    status(true);
    roster(aya, ben);
    const [add, , level, speaker] = setStreamCallbacks.mock.calls.at(-1);
    emit("system-speaker-update", { speaker: aya });
    expect(speaker()).toBe(aya.uid);
    act(() => { add(aya.uid, { id: "audio" }); level(ben.uid, 255); });
    expect(result.current.remoteStreams.aya.id).toBe("audio");
    expect(result.current.audioLevel).toBe(0);
    act(() => level(aya.uid, 128));
    expect(result.current.audioLevel).toBe(50);
    status(false);
    expect(speaker()).toBeNull();
    expect(result.current).toMatchObject({ speaker: null, audioLevel: 0 });
    expect(result.current.remoteStreams).toEqual({});
  });

  it("discards media callbacks before acknowledgement, after departure and during pause", async () => {
    const { result } = await join();
    const [add, , level] = setStreamCallbacks.mock.calls.at(-1);
    function expectIgnored(uid) {
      act(() => { add(uid, { id: "late" }); level(uid, 255); });
      expect(result.current.remoteStreams).toEqual({});
      expect(result.current.audioLevel).toBe(0);
    }
    welcome();
    roster(aya);
    expectIgnored(aya.uid);
    status(true);
    emit("system-speaker-update", { speaker: aya });
    roster(ben);
    expectIgnored(aya.uid);
    status(false);
    emit("system-speaker-update", { speaker: ben });
    expectIgnored(ben.uid);
    expect(result.current.speaker).toBeNull();
  });

  it("isolates a rejoined session from late events and releases all resources on unmount", async () => {
    const { result, unmount } = await join();
    welcome();
    status(true);
    roster(aya);
    const old = socket();
    const [oldAdd, oldRemove, oldLevel] = setStreamCallbacks.mock.calls.at(-1);
    emit("system-speaker-update", { speaker: aya });
    act(() => oldAdd(aya.uid, { id: "first" }));
    act(() => old.disconnect());
    expect(result.current.status).toBe("offline");
    expect(result.current.remoteStreams).toEqual({});
    await act(async () => { result.current.reconnect(); });
    expect(connectSocket).toHaveBeenCalledTimes(2);
    welcome();
    status(true);
    roster(ben);
    const [add] = setStreamCallbacks.mock.calls.at(-1);
    act(() => {
      add(ben.uid, { id: "second" });
      old.receive({ type: "system-session-status", payload: { active: false } });
      old.receive({ type: "webrtc-offer", payload: offer, from: aya.uid });
      oldAdd(aya.uid, { id: "late" });
      oldRemove(ben.uid);
      oldLevel(aya.uid, 255);
      old.disconnect();
    });
    expect(result.current.status).toBe("live");
    expect(result.current.remoteStreams).toEqual({ ben: { id: "second" } });
    expect(result.current.audioLevel).toBe(0);
    expect(handleWebRTCSignal).not.toHaveBeenCalled();
    closeSocket.mockClear();
    closeAllConnections.mockClear();
    unmount();
    expect(closeSocket).toHaveBeenCalledOnce();
    expect(closeAllConnections).toHaveBeenCalledOnce();
    expect(setStreamCallbacks).toHaveBeenLastCalledWith(null, null, null, null);
  });
});
