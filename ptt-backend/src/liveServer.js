const http = require('node:http');
const https = require('node:https');
const express = require('express');
const attachRoom = require('./roomTransport');
const { isLecturer } = require('./services/websocket');
const createSessionApi = require('./sessionApi');
const { StatsService } = require('./services/statsService');
const reports = require('./services/reportService');
const { buildFiles, output } = require('./webBuild');
const { setupError } = require('../setup/errors');

async function startClassroom({ settings, verifyUser, stats = new StatsService(), port = 8081,
  tls, directory = output, dev = false }) {
  const local = settings.mode === 'local';
  if (!local && !tls) throw setupError('TLS_MISSING');
  const files = buildFiles(directory);
  if (!files) throw setupError('NO_BUILD');
  const app = express();
  app.disable('x-powered-by');
  const server = local ? http.createServer(app) : https.createServer(tls, app);
  const host = local ? 'localhost' : settings.host;
  const scheme = local ? 'http://' : 'https://';
  function allowedHost(address) {
    const actualPort = server.address()?.port;
    return address === host + ':' + actualPort || (local && address === '127.0.0.1:' + actualPort);
  }
  function accepts(address, origin) {
    return allowedHost(address) && (origin === scheme + address
      || (local && dev && ['http://localhost:5173', 'http://127.0.0.1:5173'].includes(origin)));
  }

  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    });
    if (!allowedHost(req.headers.host) || (req.headers.origin && !accepts(req.headers.host, req.headers.origin))) {
      return res.sendStatus(403);
    }
    next();
  });
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/classroom/config', (_req, res) => {
    const { apiKey, appId, projectId, authDomain } = settings.firebase;
    res.json({ apiKey, appId, projectId, authDomain });
  });
  app.use('/api', createSessionApi({
    stats, reports, verifyUser,
    systemInfo: () => ({ ssid: local ? 'This computer only' : 'Classroom network', ip: host }),
  }));
  app.get(['/', '/statistics'], (_req, res) => res.sendFile('index.html', { root: directory }));
  app.use((req, res) => {
    const name = req.path.slice(1);
    if (!['GET', 'HEAD'].includes(req.method) || !files.has(name)) return res.sendStatus(404);
    if (name.startsWith('assets/')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(name, { root: directory });
  });
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ error: 'Unable to serve the classroom.' });
  });

  // Attach WebSockets only after bind succeeds. Otherwise ws forwards a
  // port collision before the caller can turn it into a useful setup error.
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, local ? '127.0.0.1' : '0.0.0.0', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const transport = attachRoom({ server, accepts, verifyUser, host, stats });
  const { room } = transport;
  const url = scheme + host + ':' + server.address().port;
  return {
    url,
    status() {
      let studentCount = 0;
      for (const ws of room.clients.keys()) {
        if (!isLecturer(ws.user)) studentCount++;
      }
      return { lecturerConnected: !!room.hostWs, active: room.isSessionActive, studentCount };
    },
    async close() {
      const stopped = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await Promise.all([stopped, transport.close()]);
      stats.endSession();
    },
  };
}

module.exports = startClassroom;
