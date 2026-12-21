const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { normalize, messages } = require('./fields');
const { describe, setupError } = require('./errors');

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/setup.css', ['setup.css', 'text/css']],
  ['/setup.js', ['client.js', 'text/javascript']],
  ['/fields.js', ['fields.js', 'text/javascript']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']],
]);

function respond(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const buffers = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error('Bad request');
    buffers.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(buffers).toString('utf8'));
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Bad request');
  return payload;
}

// This server never listens on the classroom interface. Configuration is
// touched only on explicit, same-origin requests from the operator.
function createSetupServer({ store, start, hasBuild }) {
  let running = null;
  let pendingAction = null;
  let closing = false;
  const state = () => ({
    buildReady: hasBuild(),
    running: !!running,
    ...(running && { url: running.url, ...running.status() }),
  });

  async function action(route, request, res) {
    let saved = false;
    try {
      if (route === '/api/exit') {
        if (running) throw setupError('RUNNING');
        if (request.confirm !== true) return respond(res, 400, { code: 'CONFIRM_EXIT', message: 'Confirm exit first.' });
        closing = true;
        respond(res, 200, { closed: true });
        server.close();
        return;
      }
      if (route === '/api/stop') {
        if (request.confirm !== true) throw setupError('CONFIRM_STOP');
        if (!running) throw setupError('CLOSED');
        await running.close();
        running = null;
      } else {
        if (running) throw setupError('RUNNING');
        let settings;
        if (route === '/api/start') {
          settings = normalize(store.read());
        } else {
          settings = normalize(request.settings);
          try {
            store.save(settings, request.replace === true);
            saved = true;
          } catch (error) {
            throw setupError(error.code === 'EEXIST' ? 'EEXIST' : 'WRITE_FAILED');
          }
        }
        if (route !== '/api/save') {
          if (!hasBuild()) throw setupError('NO_BUILD');
          running = await start(settings);
        }
      }
      return respond(res, 200, { ...state(), saved });
    } catch (error) {
      if (error.code === 'INVALID_INPUT' && Object.hasOwn(messages, error.field)) {
        return respond(res, 400, { code: error.code, field: error.field, message: messages[error.field] });
      }
      return respond(res, 409, { ...describe(error), saved });
    }
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const host = '127.0.0.1:' + req.socket.localPort;
    const fromPage = req.headers.origin === 'http://' + host;
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== host
        || (req.headers.origin && !fromPage)) return respond(res, 403, {});
    try {
      if (req.method === 'GET' && assets.has(req.url)) {
        const [file, type] = assets.get(req.url);
        const bytes = await fs.promises.readFile(path.join(__dirname, file));
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        return res.end(bytes);
      }
      if (req.method === 'GET' && req.url === '/api/state') return respond(res, 200, state());
      if (req.method === 'POST' && ['/api/launch', '/api/save', '/api/start', '/api/stop', '/api/exit'].includes(req.url)) {
        if (!fromPage || req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
          return respond(res, 403, {});
        }
        const input = await readBody(req);
        if (closing || pendingAction) return respond(res, 409, describe(setupError('BUSY')));
        pendingAction = action(req.url, input, res);
        try {
          return await pendingAction;
        } finally {
          pendingAction = null;
        }
      }
      respond(res, 404, {});
    } catch {
      if (!res.headersSent) respond(res, 400, { message: 'Invalid setup request.' });
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.closeClassroom = async () => {
    // A stop signal can arrive after the user clicks Start but before the
    // classroom listener has bound. Drain that action before closing it.
    closing = true;
    await pendingAction;
    const active = running;
    running = null;
    await active?.close();
  };
  return server;
}

module.exports = createSetupServer;
