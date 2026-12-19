// src/index.js
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const https = require('https');
const fs = require('fs');
const express = require('express');
const { WebSocketServer } = require('ws');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const runFile = promisify(execFile);
const createSessionApi = require('./sessionApi');

const WebSocketService = require('./services/websocket');
const { verifyClientToken } = require('./middleware/authentication');

const PORT = 8081;

// --- Certs ---
const CERT_FILE = path.join(__dirname, '..', 'cert.pem');
const KEY_FILE = path.join(__dirname, '..', 'key.pem');

if (!fs.existsSync(CERT_FILE) || !fs.existsSync(KEY_FILE)) {
  console.error("[ERROR] HTTPS certificate or key missing. Follow the HTTPS steps in SETUP.md at the project root.");
  process.exit(1);
}

const app = express();
const myIP = process.argv[2] || 'localhost';
// Health Check
app.get('/api/health', (req, res) => {

  res.json({ status: 'ok', time: new Date() });
});

async function getSSID() {
  try {
    // Looking up the network label must never stall live microphone controls.
    const { stdout } = await runFile('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-NetConnectionProfile | Select-Object -ExpandProperty Name'
    ], { windowsHide: true, timeout: 3000, encoding: 'utf8' });
    return stdout.trim().replace(/\r?\n/g, ' / ') || 'Unavailable';
  } catch {
    return 'Unavailable';
  }
}

app.use('/api', createSessionApi({
  stats: require('./services/statsService'),
  reports: require('./services/reportService'),
  verifyUser: verifyClientToken,
  systemInfo: async () => ({ ip: myIP, ssid: await getSSID() })
}));

const frontendBuildPath = path.join(__dirname, '..', '..', 'ptt-frontend', 'dist');

if (fs.existsSync(frontendBuildPath)) {
  app.use(express.static(frontendBuildPath));

  // Handle React Routing (return index.html for unknown routes)
  app.get(/(.*)/, (req, res) => {
    res.sendFile(path.join(frontendBuildPath, 'index.html'));
  });
} else {
  // C. Default Message (Development Mode)
  // If no build is found, just tell the user the backend is alive.
  app.get('/', (req, res) => {
    res.send(`
      <h1>[INFO] [System] PTT Backend is Running</h1>
      <p>WebSocket Secure (WSS) is active on port ${PORT}</p>
      <p><em>Note: React frontend build not found. If developing, run 'npm run dev' in the frontend folder.</em></p>
    `);
  });
}

const server = https.createServer({
  key: fs.readFileSync(KEY_FILE),
  cert: fs.readFileSync(CERT_FILE)
}, app);

// --- WEBSOCKET SERVER WITH LOGGING ---
const wss = new WebSocketServer({
  server,
  maxPayload: 128 * 1024,
  verifyClient: async (info, done) => {
    try {
      const token = new URL(info.req.url, 'https://localhost').searchParams.get('token');
      if (!token) return done(false, 401, 'Missing Token');
      const user = await verifyClientToken(token);
      info.req.user = user;
      return done(true);
    } catch {
      return done(false, 403, 'Sign-in failed');
    }
  }
});

const wsService = new WebSocketService(wss, myIP);
// Once Auth succeeds, this triggers the "Welcome" message
wss.on('connection', (ws, req) => {
  // 'req.user' comes from the verifyClient function
  wsService.handleConnection(ws, req.user);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[INFO] [System] PTT Backend Running on Port ${PORT}`);
});
