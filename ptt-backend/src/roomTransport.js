const { WebSocketServer, WebSocket } = require('ws');
const WebSocketService = require('./services/websocket');

// Keep the sign-in proof out of request URLs, server access logs and room
// messages. No room listener is attached until a verified identity exists.
function attachRoom({ server, accepts, verifyUser, host, stats, admissionMs = 8000 }) {
  const sockets = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 128 * 1024,
    verifyClient({ req, origin }) {
      return req.url === '/ws' && accepts(req.headers.host, origin);
    },
  });
  const room = new WebSocketService(sockets, host, stats);
  sockets.on('connection', ws => {
    const reject = message => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'system-error', payload: message }));
      ws.close(1008, 'Sign-in required');
    };
    const timer = setTimeout(() => reject('Sign-in timed out. Reconnect to try again.'), admissionMs);
    timer.unref?.();
    const clear = () => clearTimeout(timer);
    ws.once('close', clear);
    ws.once('error', clear);
    ws.once('message', async (bytes, binary) => {
      try {
        if (binary || bytes.length > 16384) throw new Error();
        const message = JSON.parse(bytes.toString());
        const proof = message?.payload?.proof;
        if (message?.type !== 'authenticate' || typeof proof !== 'string' || !proof.trim()) throw new Error();
        const person = await verifyUser(proof);
        if (ws.readyState === WebSocket.OPEN) room.handleConnection(ws, person);
      } catch (error) {
        reject(error?.code === 'ACCOUNT_NOT_ALLOWED'
          ? 'Access denied. Use a verified student account or ask the host to add your lecturer email.'
          : 'Could not verify Google sign-in. Check the network and sign in again.');
      } finally {
        clear();
      }
    });
  });
  return {
    room,
    close() {
      return new Promise(resolve => {
        sockets.close(() => resolve());
        for (const ws of sockets.clients) ws.terminate();
      });
    },
  };
}

module.exports = attachRoom;
