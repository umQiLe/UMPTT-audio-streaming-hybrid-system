// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentView from "./StudentView";
import { closeSocket, connectSocket, sendSocketMessage } from "../services/socket";
import {
  closeAllConnections,
  handleWebRTCSignal,
  initStudentConnection,
  setMicState,
} from "../services/webrtc";

vi.mock("./Header", () => ({ default: () => null }));
vi.mock("./Mascot", () => ({ default: () => null }));
vi.mock("../services/socket", () => ({
  closeSocket: vi.fn(),
  connectSocket: vi.fn(),
  sendSocketMessage: vi.fn(),
}));
vi.mock("../services/webrtc", () => ({
  closeAllConnections: vi.fn(),
  handleWebRTCSignal: vi.fn(),
  initStudentConnection: vi.fn(),
  setMicState: vi.fn(),
  setStreamCallbacks: vi.fn(),
}));

let track;
let stream;
let user;
const button = (name) => screen.getByRole("button", { name });
const socket = () => {
  const [, receive, close, open, error] = connectSocket.mock.calls.at(-1);
  return { receive, close, open, error };
};
const emit = (type, payload) => act(() => socket().receive({ type, payload }));
const activate = () => emit("system-session-status", { active: true });
const click = async (name) => {
  await act(async () => { fireEvent.click(button(name)); });
};
const pointerDown = (node, pointerId, override = {}) =>
  fireEvent.pointerDown(node, {
    pointerId, pointerType: "touch", isPrimary: true, button: 0, buttons: 1, ...override,
  });

async function join() {
  const view = render(<StrictMode><StudentView user={user} role="student" /></StrictMode>);
  await act(async () => {});
  expect(connectSocket).toHaveBeenCalledTimes(1);
  act(() => socket().open());
  activate();
  return view;
}

async function takeFloor() {
  const view = await join();
  await click("Request to Speak");
  emit("system-speak-granted");
  return view;
}

beforeEach(() => {
  vi.resetAllMocks();
  user = { uid: "student-a", getIdToken: vi.fn(async () => "fixture") };
  track = Object.assign(new EventTarget(), { readyState: "live" });
  stream = { getAudioTracks: () => [track] };
  initStudentConnection.mockResolvedValue(stream);
  handleWebRTCSignal.mockResolvedValue();
  setMicState.mockReturnValue(true);
  sendSocketMessage.mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("student requests", () => {
  it("distinguishes an explicit pause from a missing lecturer and recovers without a new sign-in", async () => {
    await join();
    emit("system-session-status", { active: false, startedAt: "2026-01-01T00:00:00Z" });
    expect(screen.getByRole("heading").textContent).toBe("Session paused");
    expect(screen.getByRole("status").textContent).toContain("microphone is off");
    emit("system-session-status", { active: false, startedAt: null });
    expect(screen.getByRole("heading").textContent).toBe("Waiting for the lecturer");
    activate();
    expect(button("Request to Speak").disabled).toBe(false);
    expect(connectSocket).toHaveBeenCalledTimes(1);
  });

  it("does not request the floor until the peer connects or show a live mic during negotiation", async () => {
    await join();
    let finish;
    initStudentConnection.mockImplementationOnce((_, { onNegotiating }) => {
      onNegotiating();
      return new Promise((resolve) => { finish = resolve; });
    });
    fireEvent.click(button("Request to Speak"));
    expect(button("Connecting audio…").disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/muted/i);
    expect(sendSocketMessage).not.toHaveBeenCalled();
    expect(setMicState).not.toHaveBeenCalled();
    await act(async () => { finish(stream); });
    expect(sendSocketMessage.mock.calls).toEqual([["request-to-speak"]]);
  });

  it("recovers interrupted speaking without reopening the mic on retry", async () => {
    await takeFloor();
    pointerDown(button("Hold to Talk"), 1);
    const { onFailure } = initStudentConnection.mock.calls[0][1];
    act(() => onFailure());
    expect(screen.getByRole("status").textContent).toMatch(/connection lost/i);
    expect(sendSocketMessage).toHaveBeenLastCalledWith("finished-speaking");
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
    await click("Retry microphone");
    act(() => onFailure());
    expect(button("Hold to Talk").getAttribute("aria-pressed")).toBe("false");
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
  });

  it("restores keyboard focus on a grant, without speaking until a fresh hold", async () => {
    await join();
    button("Request to Speak").focus();
    await click("Request to Speak");
    emit("system-request-acknowledged");
    emit("system-speak-granted");
    expect(document.activeElement).toBe(button("Hold to Talk"));
    expect(setMicState).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement, { key: " ", repeat: true });
    expect(setMicState).not.toHaveBeenCalled();
  });

  it("offers explicit reconnection after a previous class ends", async () => {
    await takeFloor();
    const previous = socket();
    emit("system-error", "The previous class has ended. Please rejoin to enter the new session.");
    act(() => previous.close());
    expect(screen.getByRole("status").textContent).toMatch(/previous class has ended/i);
    expect(connectSocket).toHaveBeenCalledTimes(1);
    await click("Reconnect");
    act(() => socket().open());
    activate();
    expect(button("Request to Speak").disabled).toBe(false);
    expect(connectSocket).toHaveBeenCalledTimes(2);
  });

  it("waits for a gesture, retries denied audio, and keeps the queued turn when the floor opens", async () => {
    await join();
    expect(initStudentConnection).not.toHaveBeenCalled();
    initStudentConnection.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    await click("Request to Speak");
    expect(screen.getByRole("status").textContent).toMatch(/allow microphone/i);
    expect(sendSocketMessage).not.toHaveBeenCalled();
    await click("Retry microphone");
    expect(sendSocketMessage).toHaveBeenCalledWith("request-to-speak");
    expect(button("Sending…").disabled).toBe(true);
    emit("system-request-acknowledged");
    emit("system-speaker-update", { speaker: null });
    expect(button("Requested").disabled).toBe(true);
    expect(sendSocketMessage).toHaveBeenCalledTimes(1);
    vi.useFakeTimers();
    await click("Cancel Request");
    expect(sendSocketMessage).toHaveBeenLastCalledWith("cancel-request");
    emit("system-request-cancelled");
    expect(button("Wait 3s").disabled).toBe(true);
    act(() => vi.advanceTimersByTime(3000));
    await click("Request to Speak");
    expect(initStudentConnection).toHaveBeenCalledTimes(2);
    expect(sendSocketMessage).toHaveBeenLastCalledWith("request-to-speak");
  });

  it("offers a retry when audio loading aborts on the current attempt", async () => {
    await join();
    initStudentConnection.mockRejectedValueOnce(new DOMException("worklet unavailable", "AbortError"));
    await click("Request to Speak");
    expect(screen.getByRole("status").textContent).toMatch(/microphone unavailable/i);
    expect(sendSocketMessage).not.toHaveBeenCalled();
    await click("Retry microphone");
    expect(sendSocketMessage).toHaveBeenCalledWith("request-to-speak");
  });

  it("ignores late media permission after a pause and starts the next session cleanly", async () => {
    await join();
    let finish;
    initStudentConnection.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button("Request to Speak"));
    expect(button("Connecting microphone…").disabled).toBe(true);
    emit("system-session-status", { active: false });
    await act(async () => { finish(stream); });
    expect(screen.getByRole("heading").textContent).toMatch(/waiting/i);
    expect(sendSocketMessage).not.toHaveBeenCalled();
    expect(setMicState).not.toHaveBeenCalledWith(true);
    activate();
    await click("Request to Speak");
    expect(initStudentConnection).toHaveBeenCalledTimes(2);
  });

  it("does not unmute or send another request if a grant arrives during microphone setup", async () => {
    await join();
    let finish;
    initStudentConnection.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(button("Request to Speak"));
    emit("system-speaker-update", { speaker: { uid: user.uid } });
    await act(async () => { finish(stream); });
    expect(button("Hold to Talk").disabled).toBe(false);
    expect(setMicState).not.toHaveBeenCalledWith(true);
    expect(sendSocketMessage).not.toHaveBeenCalled();
  });

  it("requires a fresh request after losing the socket and ignores stale callbacks", async () => {
    await takeFloor();
    const stale = socket();
    pointerDown(button("Hold to Talk"), 4);
    act(() => stale.close());
    expect(setMicState).toHaveBeenLastCalledWith(false);
    expect(closeAllConnections).toHaveBeenCalled();
    await click("Reconnect");
    expect(connectSocket).toHaveBeenCalledTimes(2);
    act(() => socket().open());
    activate();
    act(() => stale.receive({ type: "system-speak-granted" }));
    expect(button("Request to Speak").disabled).toBe(false);
    expect(screen.queryByText("Release Floor")).toBeNull();
  });

  it("provides a retry after an unanswered send and preserves removal feedback on close", async () => {
    await join();
    vi.useFakeTimers();
    await click("Request to Speak");
    act(() => vi.advanceTimersByTime(10000));
    expect(screen.getByRole("status").textContent).toMatch(/did not respond/i);
    await click("Reconnect");
    const current = socket();
    emit("system-error", "You were kicked from the session.");
    act(() => current.close());
    expect(screen.getByRole("heading").textContent).toMatch(/access denied/i);
  });
});

describe("push to talk", () => {
  it.each([
    ["pointer up", (node) => fireEvent.pointerUp(node, { pointerId: 1 })],
    ["cancelled touch", (node) => fireEvent.pointerCancel(node, { pointerId: 1 })],
    ["lost capture", (node) => fireEvent.lostPointerCapture(node, { pointerId: 1 })],
    ["button blur", (node) => fireEvent.blur(node)],
    ["window blur", () => window.dispatchEvent(new Event("blur"))],
    ["hidden tab", () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      document.dispatchEvent(new Event("visibilitychange"));
    }],
  ])("mutes exactly once on %s", async (_, interrupt) => {
    await takeFloor();
    const node = button("Hold to Talk");
    pointerDown(node, 1);
    expect(button("Release to Mute").getAttribute("aria-pressed")).toBe("true");
    act(() => { interrupt(node); });
    fireEvent.pointerUp(node, { pointerId: 1 });
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
    expect(sendSocketMessage.mock.calls).toEqual([
      ["request-to-speak"], ["speaking-started"], ["finished-speaking"],
    ]);
    expect(button("Hold to Talk").getAttribute("aria-pressed")).toBe("false");
  });

  it("ignores secondary touches and mouse buttons without losing the primary hold", async () => {
    await takeFloor();
    const node = button("Hold to Talk");
    pointerDown(node, 2, { isPrimary: false });
    pointerDown(node, 3, { pointerType: "mouse", button: 2, buttons: 2 });
    expect(setMicState).not.toHaveBeenCalled();
    pointerDown(node, 1);
    fireEvent.pointerUp(node, { pointerId: 2 });
    expect(setMicState.mock.calls).toEqual([[true]]);
    fireEvent.pointerUp(node, { pointerId: 1 });
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
  });

  it.each([" ", "Enter"])("supports the %j key, ignores repeats and requires a new hold after a release", async (key) => {
    await takeFloor();
    const node = button("Hold to Talk");
    fireEvent.keyDown(node, { key });
    fireEvent.keyDown(node, { key, repeat: true });
    fireEvent.keyUp(node, { key });
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
    await click("Release Floor");
    expect(sendSocketMessage).toHaveBeenLastCalledWith("release-floor");
    expect(button("Wait 3s").disabled).toBe(true);
  });

  it("mutes on forced release and clears the peer on session end or unmount", async () => {
    const view = await takeFloor();
    pointerDown(button("Hold to Talk"), 7);
    emit("system-speaker-update", { speaker: { uid: "student-b", name: "Blair" } });
    expect(setMicState).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole("status").textContent).toContain("Blair");
    closeAllConnections.mockClear();
    emit("system-session-status", { active: false });
    expect(closeAllConnections).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(closeSocket).toHaveBeenCalled();
    expect(closeAllConnections).toHaveBeenCalledTimes(2);
  });

  it("mutes when the device disappears and recovers without re-requesting a held floor", async () => {
    await takeFloor();
    fireEvent.keyDown(button("Hold to Talk"), { key: " " });
    act(() => { track.dispatchEvent(new Event("ended")); });
    expect(setMicState).toHaveBeenLastCalledWith(false);
    await click("Retry microphone");
    expect(button("Hold to Talk").disabled).toBe(false);
    expect(sendSocketMessage.mock.calls.filter(([type]) => type === "request-to-speak")).toHaveLength(1);
  });

  it("reverts to mute if the speaking notification could not be sent", async () => {
    await takeFloor();
    sendSocketMessage.mockReturnValueOnce(false);
    pointerDown(button("Hold to Talk"), 2);
    expect(setMicState.mock.calls).toEqual([[true], [false]]);
    expect(button("Reconnect").disabled).toBe(false);
  });
});
