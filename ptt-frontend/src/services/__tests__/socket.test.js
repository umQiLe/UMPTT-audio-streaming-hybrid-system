// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeSocket, connectSocket, sendSocketMessage } from "../socket";

class MockWebSocket {
  static OPEN = 1;

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.send = vi.fn();
    // Browsers deliver close asynchronously. Tests control its arrival.
    this.close = vi.fn(() => { this.readyState = 2; });
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  receive(message) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  remoteClose(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }

  messages() {
    // Classroom messages follow the sign-in frame, tested separately below.
    return this.send.mock.calls.slice(1).map(([frame]) => JSON.parse(frame));
  }
}

describe("classroom socket", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal("window", { location: { protocol: "https:", host: "localhost:8081" } });
  });

  afterEach(() => {
    closeSocket();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("keeps the proof out of the URL and sends it before any classroom message", () => {
    const ws = connectSocket("fictional + & ?", null, null, () => sendSocketMessage("register-as-host"));
    expect(ws.url).toBe("wss://localhost:8081/ws");
    expect(ws.send).not.toHaveBeenCalled();
    ws.open();
    expect(ws.send.mock.calls.map(([frame]) => JSON.parse(frame))).toEqual([
      { type: "authenticate", payload: { proof: "fictional + & ?" } },
      { type: "register-as-host", payload: {} },
    ]);
    window.location.protocol = "http:";
    expect(connectSocket("sample").url).toBe("ws://localhost:8081/ws");
  });

  it("does not announce a connection or start timers after a failed first send", () => {
    const opened = vi.fn();
    const disconnected = vi.fn();
    const ws = connectSocket("fictional", null, disconnected, opened);
    ws.send.mockImplementationOnce(() => { throw new Error("Offline"); });
    ws.open();
    expect(opened).not.toHaveBeenCalled();
    expect(disconnected).toHaveBeenCalledOnce();
    expect(ws.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends only when open and reports whether the action was sent", () => {
    const onOpen = vi.fn();
    const ws = connectSocket("sample", null, null, onOpen);
    expect(sendSocketMessage("request-to-speak")).toBe(false);
    ws.open();
    expect(onOpen).toHaveBeenCalledOnce();
    expect(sendSocketMessage("request-to-speak")).toBe(true);
    expect(sendSocketMessage("report", { value: 3 })).toBe(true);
    ws.remoteClose();
    expect(sendSocketMessage("request-to-speak")).toBe(false);
    expect(ws.messages()).toEqual([
      { type: "request-to-speak", payload: {} },
      { type: "report", payload: { value: 3 } },
    ]);
  });

  it("ignores malformed frames and delivers the next classroom update", () => {
    const receive = vi.fn();
    const ws = connectSocket("sample", receive);
    ws.open();
    ws.onmessage({ data: "incomplete {" });
    ws.receive(null);
    ws.receive({ payload: {} });
    const update = { type: "system-speaker-update", payload: { speaker: null } };
    ws.receive(update);
    expect(receive).toHaveBeenCalledExactlyOnceWith(update);
  });

  it("measures one round trip per ping and consumes pong internally", () => {
    const receive = vi.fn();
    const ws = connectSocket("sample", receive);
    ws.open();
    ws.receive({ type: "pong" });
    vi.advanceTimersByTime(5000);
    vi.advanceTimersByTime(37);
    ws.receive({ type: "pong" });
    ws.receive({ type: "pong" });
    expect(receive).not.toHaveBeenCalled();
    expect(ws.messages()).toEqual([
      { type: "ping" },
      { type: "latency-update", payload: { rtt: 37 } },
    ]);
  });

  it("disconnects an open but unresponsive socket once after four missed intervals", () => {
    const error = vi.fn();
    const disconnect = vi.fn();
    const ws = connectSocket("sample", null, disconnect, null, error);
    ws.open();
    const { onclose } = ws;
    vi.advanceTimersByTime(24_999);
    expect(ws.messages()).toEqual([{ type: "ping" }]);
    expect(disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    onclose({ code: 1006 });
    vi.advanceTimersByTime(30_000);
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls[0][0].message).toMatch(/timed out/i);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(ws.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(sendSocketMessage("request-to-speak")).toBe(false);
  });

  it("gives a suspended tab time to process a reply without counting sleep as network delay", () => {
    const disconnect = vi.fn();
    const ws = connectSocket("sample", null, disconnect);
    ws.open();
    vi.advanceTimersByTime(5000);
    vi.setSystemTime(120_000);
    vi.advanceTimersByTime(5000);
    ws.receive({ type: "pong" });
    expect(ws.messages()).toEqual([{ type: "ping" }]);
    vi.advanceTimersByTime(5025);
    ws.receive({ type: "pong" });
    expect(disconnect).not.toHaveBeenCalled();
    expect(ws.messages().at(-1)).toEqual({ type: "latency-update", payload: { rtt: 25 } });
  });

  it.each(["action", "ping", "latency-update"])("handles a synchronous %s send failure once", (kind) => {
    const error = vi.fn();
    const disconnect = vi.fn();
    const ws = connectSocket("sample", null, disconnect, null, error);
    ws.open();
    const { onclose, onerror } = ws;
    if (kind === "latency-update") vi.advanceTimersByTime(5000);
    ws.send.mockImplementationOnce(() => { throw new Error("Transport unavailable"); });
    if (kind === "action") expect(sendSocketMessage("request-to-speak")).toBe(false);
    if (kind === "ping") vi.advanceTimersByTime(5000);
    if (kind === "latency-update") ws.receive({ type: "pong" });
    onerror({});
    onclose({ code: 1006 });
    expect(error).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(ws.close).toHaveBeenCalledOnce();
    expect(sendSocketMessage("release-floor")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not tear down a replacement opened by the failed connection's error handler", () => {
    const disconnect = vi.fn();
    let replacement;
    const first = connectSocket("first", null, disconnect, null, () => {
      replacement = connectSocket("next");
      replacement.open();
    });
    first.open();
    const { onclose } = first;
    first.send.mockImplementationOnce(() => { throw new Error("Offline"); });
    expect(sendSocketMessage("request-to-speak")).toBe(false);
    onclose({ code: 1006 });
    expect(disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(replacement.messages()).toEqual([{ type: "ping" }]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("isolates a replacement from delayed events, heartbeats and pending pongs", () => {
    const staleEvent = vi.fn();
    const first = connectSocket("first", staleEvent, staleEvent, staleEvent, staleEvent);
    first.open();
    vi.advanceTimersByTime(5000);
    staleEvent.mockClear();
    const { onclose, onopen, onerror, onmessage } = first;

    const next = connectSocket("next");
    expect(first.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    next.open();
    onopen();
    onmessage({ data: JSON.stringify({ type: "system-welcome" }) });
    onerror({});
    onclose({ code: 1006 });
    next.receive({ type: "pong" });
    expect(staleEvent).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(next.messages()).toEqual([{ type: "ping" }]);
  });

  it("detaches immediately when leaving, even if the browser delays close", () => {
    const disconnect = vi.fn();
    const ws = connectSocket("sample", null, disconnect);
    ws.open();
    const { onclose } = ws;
    closeSocket();
    closeSocket();
    onclose({ code: 1000 });
    expect(ws.close).toHaveBeenCalledOnce();
    expect(disconnect).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [1000, false, ["disconnect"]],
    [1006, false, ["error", "disconnect"]],
    [1006, true, ["error", "disconnect"]],
  ])("reports remote close %i (prior error %s) exactly once", (code, hadError, expected) => {
    const events = [];
    const ws = connectSocket("sample", null, () => events.push("disconnect"), null, () => events.push("error"));
    ws.open();
    if (hadError) ws.onerror({});
    ws.remoteClose(code);
    expect(events).toEqual(expected);
    expect(vi.getTimerCount()).toBe(0);
  });
});
