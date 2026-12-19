// This standalone local runner is never imported by the production server.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { roster } from "./roster.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const pathHere = (path) => fileURLToPath(new URL(path, import.meta.url));
const backend = createRequire(new URL("../../ptt-backend/package.json", import.meta.url));
const express = backend("express");
const { WebSocketServer } = backend("ws");
const WebSocketService = backend("./src/services/websocket");
const { StatsService } = backend("./src/services/statsService");
const reports = backend("./src/services/reportService");
const createSessionApi = backend("./src/sessionApi");

const bundle = await build({
  root,
  mode: "classroom-demo",
  configFile: false,
  envDir: false,
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@", replacement: pathHere("../src") },
      { find: /^(?:\.\.?\/services\/firebase(?:\.js)?|firebase\/auth)$/, replacement: pathHere("./identity.js") },
      { find: /^\.\/media\.js$/, replacement: pathHere("./audio.js") },
    ],
  },
  build: { write: false },
});
const assets = new Map(bundle.output.map((entry) => [
  "/" + entry.fileName, entry.type === "chunk" ? entry.code : entry.source,
]));
if (!assets.has("/index.html")) throw new Error("The classroom bundle is incomplete.");
if (process.argv.includes("--check")) {
  console.log("Demo bundle built successfully. No server started.");
} else {
  runClassroom(assets);
}

function runClassroom(assets) {
  const app = express();
  const localHost = "127.0.0.1";
  const port = Number(process.argv[2] || 4180);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid demo port");
  const address = `${localHost}:${port}`;
  const origin = "http://" + address;
  const stats = new StatsService({ persist: false });
  function identify(key) {
    if (!Object.hasOwn(roster, key)) throw new Error("Choose a demo participant.");
    return roster[key];
  }

  app.use((req, res, next) => {
    if (req.headers.host !== address) return res.sendStatus(403);
    res.set("Cache-Control", "no-store");
    res.set("Permissions-Policy", "microphone=(), camera=()");
    res.set("Content-Security-Policy", `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://${address}; frame-ancestors 'none'`);
    next();
  });
  app.use("/api", createSessionApi({
    stats, reports, verifyUser: identify,
    systemInfo: () => ({ ssid: "Demo on this computer", ip: localHost }),
  }));
  for (const file of ["logo.png", "vad-processor.js"]) {
    const resource = readFileSync(pathHere("../public/" + file));
    app.get("/" + file, (_req, res) => res.type(file.slice(file.lastIndexOf("."))).send(resource));
  }
  for (const [file, data] of assets) {
    if (file === "/index.html") continue;
    app.get(file, (_req, res) => res.type(file.slice(file.lastIndexOf("."))).send(Buffer.from(data)));
  }

  app.get("/", (req, res) => {
    if (!Object.hasOwn(roster, req.query.as)) return res.type("html").send(chooser);
    const person = identify(req.query.as);
    const notice = `<aside style="background:#162538;color:white;font:14px system-ui;padding:8px;text-align:center">Local demo · ${person.name} · Simulated mic &nbsp; <a href="/" style="color:#a8e9d6">Switch role</a></aside>`;
    res.type("html").send(String(assets.get("/index.html")).replace("<body>", "<body>" + notice));
  });

  const server = createServer(app);
  const sockets = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: 128 * 1024,
    verifyClient({ origin: requestOrigin, req }) {
      if (req.headers.host !== address || requestOrigin !== origin) return false;
      let role;
      try {
        role = new URL(req.url, origin).searchParams.get("token");
      } catch {
        return false;
      }
      if (!Object.hasOwn(roster, role)) return false;
      req.person = identify(role);
      return true;
    },
  });
  const room = new WebSocketService(sockets, localHost, stats);
  sockets.on("connection", (ws, req) => room.handleConnection(ws, req.person));
  server.listen(port, localHost, () => console.log("Local classroom ready at " + origin + " (process " + process.pid + ")"));
}

const chooser = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/png" href="/logo.png">
<title>UMPTT · Local classroom</title>
<style>
body{margin:0;background:#f4f6fa;color:#142238;font:16px/1.55 "Segoe UI",sans-serif}
main{margin:clamp(2rem,10vh,8rem) auto;max-width:42rem;padding:0 1.25rem}
h1{font-size:clamp(2rem,5vw,3rem);line-height:1.15;margin:1rem 0;letter-spacing:-.04em}
p{color:#495c71}strong{color:#0b7467}a{display:flex;justify-content:space-between;align-items:center;padding:1.15rem;margin:.75rem 0;background:white;color:inherit;text-decoration:none;border:1px solid #d8dee8;border-radius:1rem}
a:hover,a:focus-visible{border-color:#0b7467;box-shadow:0 4px 15px #17453910}
a span{font-size:.88rem}small{display:block;color:#495c71;margin-top:1.5rem}
</style></head><body><main>
<strong>UMPTT / Local demo</strong><h1>Try a classroom</h1>
<p>Open the lecturer first, then open both students. Each role uses a separate tab. Request the mic as Aya, queue Ben and grant his turn from the lecturer’s screen.</p>
${Object.entries(roster).map(([id, user]) => `<a href="/?as=${id}" target="_blank" rel="noopener"><b>${user.name}</b><span>${id === "lecturer" ? "Lecturer" : "Student"} ↗</span></a>`).join("")}
<small>The microphone uses a generated tone. Accounts and statistics are fictional and stay in memory. No real sign-in is needed.</small>
</main></body></html>`;
