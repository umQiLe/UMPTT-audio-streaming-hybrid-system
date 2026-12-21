const PING_INTERVAL_MS = 5000;
const PONG_GRACE_TICKS = 4;
let current = null;

function release(connection) {
  current = null;
  clearInterval(connection.heartbeat);
  const { ws } = connection;
  ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null;
}

export const closeSocket = () => {
  if (!current) return;
  const { ws } = current;
  // The close event can arrive after a new session has already connected.
  release(current);
  ws.close();
};

function reportError(connection, event) {
  if (connection.reportedError) return;
  connection.reportedError = true;
  connection.onError?.(event);
}

function disconnect(connection, event, closeTransport = false) {
  if (current !== connection) return;
  release(connection);
  if (closeTransport) connection.ws.close();
  if (event.code !== 1000) reportError(connection, event);
  // An error handler may already have opened another classroom.
  if (!current) connection.onDisconnect?.();
}

function sendFrame(connection, message) {
  if (!connection || current !== connection || connection.ws.readyState !== WebSocket.OPEN) return false;
  let frame;
  try {
    frame = JSON.stringify(message);
  } catch {
    return false;
  }
  try {
    connection.ws.send(frame);
  } catch {
    disconnect(connection, new Error("Could not send to the classroom."), true);
    return false;
  }
  return true;
}

export const sendSocketMessage = (type, payload = {}) => sendFrame(current, { type, payload });

export const connectSocket = (token, onMessage, onDisconnect, onOpen, onError) => {
  closeSocket();
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
  const connection = { ws, heartbeat: null, onDisconnect, onError, reportedError: false };
  current = connection;
  let sentAt = null;
  let missedTicks = 0;

  ws.onopen = () => {
    if (current !== connection || connection.heartbeat !== null) return;
    if (!sendFrame(connection, { type: "authenticate", payload: { proof: token } })) return;
    connection.heartbeat = setInterval(() => {
      if (current !== connection || ws.readyState !== WebSocket.OPEN) return;
      // Keep one ping in flight. Count actual timer callbacks so a background
      // tab can process queued replies when it wakes after a long suspension.
      if (sentAt !== null) {
        if (++missedTicks >= PONG_GRACE_TICKS) {
          disconnect(connection, new Error("The classroom connection timed out."), true);
        }
        return;
      }
      sentAt = Date.now();
      missedTicks = 0;
      sendFrame(connection, { type: "ping" });
    }, PING_INTERVAL_MS);
    onOpen?.();
  };

  ws.onmessage = (event) => {
    if (current !== connection) return;
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      // The frame may contain private data. Do not log its contents.
      return;
    }
    if (typeof data?.type !== "string") return;
    if (data.type === "pong") {
      if (sentAt !== null) {
        const rtt = Date.now() - sentAt;
        sentAt = null;
        // A reply queued during page suspension is proof of life, not a
        // measurement of network latency.
        if (Number.isFinite(rtt) && rtt >= 0 && rtt < PING_INTERVAL_MS * PONG_GRACE_TICKS) {
          sendFrame(connection, { type: "latency-update", payload: { rtt } });
        }
      }
      return;
    }
    onMessage?.(data);
  };

  ws.onerror = (event) => {
    if (current === connection) reportError(connection, event);
  };

  ws.onclose = (event) => disconnect(connection, event);

  return ws;
};
