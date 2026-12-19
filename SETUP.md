# UMPTT setup guide

**For a quick trial**, follow steps 1 and 2. You can exercise the student controls, lecturer dashboard, WebRTC and PDF reports on one computer.

**For a real classroom**, follow steps 1, 3, 4, 5 and 7. Use a complete checkout, real accounts, trusted HTTPS and an approved network. Step 6 explains the optional Windows launchers.

All PowerShell commands start at the repository root unless a block changes directory. On macOS or Linux, use `npm` in place of `npm.cmd` for the local demo. The Windows launchers require Windows.

## 1. Get the project and install dependencies

Install [Git](https://git-scm.com/downloads) and [Node.js 24 with npm](https://nodejs.org/en/download). Use a current Chrome browser. The locked Vite and jsdom versions require a newer runtime than Node 18. The verification run used Node 24.20.0 on Windows.

For a new checkout, open PowerShell in the folder where you keep projects.

```powershell
git clone https://github.com/umQiLe/FYP.git
Set-Location .\FYP
```

Already have the project? Open the folder containing `ptt-frontend` and `ptt-backend`. Skip the clone. A sparse review checkout can run the demo with its selected files. A live classroom also needs the Firebase client and server modules from the full repository.

```powershell
node --version
npm.cmd --version
npm.cmd --prefix ptt-backend ci --ignore-scripts
npm.cmd --prefix ptt-frontend ci --ignore-scripts
```

Each package has its own lockfile. [`npm ci`](https://docs.npmjs.com/cli/v11/commands/npm-ci/) replaces that package’s existing `node_modules` and leaves the lockfile unchanged. Run it on initial setup or after a lockfile change. The demo needs both packages. An internet connection is normally needed for the first install.

## 2. Run the local demo

```powershell
npm.cmd --prefix ptt-frontend run demo
```

Wait for **Local classroom ready**. Open [the role chooser](http://127.0.0.1:4180/) and keep the terminal open.

1. Open **Dr. Lee** first. The lecturer dashboard should show **Live**. Mute the lecturer speaker if you want a silent test.
2. Open **Aya Tan** and **Ben Lim** in separate tabs from the chooser. The lecturer should see two active students.
3. As Aya, press **Request to Speak**. When **Hold to Talk** appears, hold it for a second, then let go. Releasing mutes Aya while she keeps her turn.
4. As Ben, request the microphone. As Dr. Lee, open **Requests** and grant Ben the floor. The queue should clear. Ben can now hold the button to speak.
5. Pause and resume the room. Check **Statistics**, **System Health** and the PDF download. Stop the server with Ctrl+C.

The demo binds to `127.0.0.1`. Its QR code is local to this computer. The demo uses a generated tone, blocks device microphone and camera access, and keeps classroom records in memory. It needs no Firebase project, certificates or firewall changes. If port 4180 is busy, run `npm.cmd --prefix ptt-frontend run demo -- 4181` and use [port 4181](http://127.0.0.1:4181/).

## 3. Configure Firebase for a live classroom

Use the **same Firebase project** for the browser and the backend. The lecturer and students need internet access for Google sign-in. Local Wi-Fi carries the classroom connections.

### Enable sign-in

1. In the [Firebase console](https://console.firebase.google.com/), select the class project and [register a web app](https://firebase.google.com/docs/web/setup). Save its web configuration for the next step.
2. Under **Authentication → Sign-in method**, enable [Google](https://firebase.google.com/docs/auth/web/google-signin), choose the project support email, and save.
3. Under **Authentication → Settings → Authorized domains**, add the exact classroom hostname used in the browser, without a scheme, port or path. For a local developer sign-in, check `localhost` separately. If an address is unsuitable for OAuth, use an approved DNS hostname that all participating devices can resolve. See [Firebase’s redirect domain guidance](https://support.google.com/firebase/answer/6400741?hl=en).

### Browser configuration

Create `ptt-frontend/.env.local` as plain UTF-8 text. Replace the six example values with the corresponding web app fields from **Project settings → General → Your apps**.

```dotenv
VITE_FIREBASE_API_KEY=replace-with-apiKey
VITE_FIREBASE_AUTH_DOMAIN=replace-with-authDomain
VITE_FIREBASE_PROJECT_ID=replace-with-projectId
VITE_FIREBASE_STORAGE_BUCKET=replace-with-storageBucket
VITE_FIREBASE_MESSAGING_SENDER_ID=replace-with-messagingSenderId
VITE_FIREBASE_APP_ID=replace-with-appId
```

Use the project’s supplied `authDomain` value. [Vite includes `VITE_` settings in browser code](https://vite.dev/guide/env-and-mode). Keep the Admin SDK credential on the server. Restart Vite or rebuild the frontend after editing these settings.

### Server configuration

Ask the project administrator for the authorized Firebase Admin service account for this server. If the project permits a new key, follow [Firebase’s service account setup](https://firebase.google.com/docs/admin/setup) in **Project settings → Service accounts**. Store the original credential outside the checkout and protect it as a private key.

The current backend parses `FIREBASE_SERVICE_ACCOUNT` as a **JSON string**. Supply it through the server’s secret manager or put the following entry in `ptt-backend/.env` on the host only.

```dotenv
FIREBASE_SERVICE_ACCOUNT='<complete service-account JSON on one line>'
```

Replace the entire placeholder inside the outer single quotes with the JSON object, including its braces and JSON double quotes. Preserve escaped `\n` sequences inside the private key. Use a trusted local editor to compact the JSON. A filename or base64 string will fail JSON parsing. Keep the value out of shell history, online formatters, logs, screenshots, chat and Git. Restrict access to the host account that runs the server.

### Account roles

| Account domain | Role |
| --- | --- |
| `@um.edu.my` or `@gmail.com` | Lecturer |
| `@siswa.um.edu.my` or `@siswa-old.um.edu.my` | Student |

Only one lecturer can host a room. Other domains and explicitly unverified identities are refused. **The existing Gmail exception permits personal Gmail users to host.** Review that policy before opening access beyond a controlled class.

## 4. Prepare HTTPS and connectivity

Choose a stable hostname or LAN IPv4 address for the lecturer’s computer. It must be reachable from each student browser and match the certificate. A student phone’s `localhost` always points to the phone itself.

For an actual class, have the network administrator provision a certificate trusted by the participating devices and a matching private key. The server reads the following PEM files.

| File on the host | Contents |
| --- | --- |
| `ptt-backend/cert.pem` | Server certificate with the classroom hostname or IP, including any required intermediate chain |
| `ptt-backend/key.pem` | Matching private key, readable only by the server account |

[Browser microphone capture requires a secure context](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). Verify the page opens on each device without a certificate warning. Keep the private key on the server.

### Optional development certificates

For a development machine you control, use [mkcert](https://github.com/FiloSottile/mkcert) from its [official releases](https://github.com/FiloSottile/mkcert/releases). Place the Windows executable at `bin/mkcert.exe`. The commands below install a local development trust root and create the two server files. Run them only on an authorized development computer, using its actual LAN address. Generating a new pair replaces files at the specified paths, so keep this workflow separate from administrator-provisioned certificates.

```powershell
$classHost = '192.168.1.42'  # Replace with the development computer's LAN IP
.\bin\mkcert.exe -install
.\bin\mkcert.exe -cert-file .\ptt-backend\cert.pem -key-file .\ptt-backend\key.pem $classHost localhost 127.0.0.1
```

Trust on the development computer does not extend to phones. For controlled test devices follow [mkcert’s mobile guidance](https://github.com/FiloSottile/mkcert#mobile-devices). Never distribute `rootCA-key.pem` or the server’s private key. Use an organization-approved certificate for a class of students.

### Network checklist

- Use a network that allows devices to reach the host. Guest networks often isolate clients.
- For the built app, have the administrator permit inbound TCP 8081 from the approved class network. Restrict the rule to the intended interface, profile and source addresses using [Windows Firewall guidance](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/configure). Keep unrelated rules intact.
- The development server uses TCP 5173 and proxies `/api` and `/ws` to the backend on 8081. WebRTC also needs a working peer-to-peer media path. A successful page load alone does not verify audio.

## 5. Build and start a live classroom

This path uses existing certificates and leaves firewall management to the administrator. From the repository root, build the frontend first. Replace the example hostname with the exact name used in Firebase and on the certificate.

```powershell
npm.cmd --prefix ptt-frontend run build
```

After the build succeeds, start the HTTPS server in the same terminal.

```powershell
$classHost = 'classroom.example.edu'
node .\ptt-backend\src\index.js $classHost
```

Visit `https://<classroom-host>:8081/api/health`. Expect JSON with `"status":"ok"` and a timestamp. Next open `https://<classroom-host>:8081/` and sign in as the lecturer. The server serves the built `ptt-frontend/dist` directory, HTTP API and WebSocket connections on the same port. The hostname argument also supplies the join address shown in the QR code.

Keep the terminal open. Use Ctrl+C to stop the server. Rebuild after browser code or web configuration changes, and restart the backend after server changes.

## 6. Windows launchers and development

Two existing shortcuts automate additional system tasks. Both detect a LAN IP, may generate replacement certificates with mkcert when the IP changes, and can request elevated Windows permissions. Use the direct startup in step 5 for managed certificates or firewall policies.

| Command from repository root | What it runs | Where to open |
| --- | --- | --- |
| `.\LAUNCH_PTT.bat` | `ptt-backend/serve_prod.js` and the existing frontend build from step 5 | `https://<lan-ip>:8081/` |
| `npm.cmd --prefix ptt-backend run serve` | `ptt-backend/serve.js`, the backend and Vite hot reload together | `https://<lan-ip>:5173/` |

Run one mode at a time. The batch file prefers `bin/node.exe` if present and otherwise uses the system Node.js installation. A portable executable alone does not install dependencies or build the web app.

**Firewall effects.** Both scripts try to enable an existing rule called `80fypgogo` and disable the rules named `Node.js JavaScript Runtime` and `node.exe`. On shutdown they attempt the opposite settings. They do not save the previous rule states or create the custom rule. Review the scope with the administrator first. A launcher success message alone cannot establish that another device can connect.

## 7. Check a live classroom

1. On the lecturer computer, confirm the green **Live** status and verify the QR address matches the approved hostname and port.
2. On a phone on the class network, open the QR link, sign in with a student account and request a turn. Grant browser microphone permission when prompted.
3. Hold **Hold to Talk** for two seconds and verify sound through the lecturer’s speaker. Release to mute. Choose **Release Floor** to give up the turn. If the browser blocks playback, choose **Enable speaker audio** on the lecturer screen.
4. Add a second student. Test queueing, handoff, pause, resume and reconnection. During a pause the microphone should turn off and pending requests should clear.
5. Open **Statistics**, check the speaking times, and download a PDF before ending the class. Reports include student details. Store them according to classroom policy.

A quick reconnect by the same lecturer within 10 seconds can resume the class. A different lecturer or an expired session starts a new roster. The live server uses `ptt-backend/data/sessions.json` and retains the current class only. Starting a new class replaces the previous record.

## 8. Run the checks

These commands use the installed dependencies. Stop the demo first if you want to keep the terminals easy to distinguish.

```powershell
npm.cmd --prefix ptt-backend test -- --runInBand --runTestsByPath tests/stats.test.js tests/websocket.test.js tests/classroom.integration.test.js
npm.cmd --prefix ptt-frontend test
npm.cmd --prefix ptt-frontend run lint
npm.cmd --prefix ptt-frontend run demo:build
```

The backend integration tests use temporary loopback connections, fictional identities and in-memory statistics. The demo build checks the browser bundle without starting a server. For the checks performed on this revision, see the [verification notes](docs/verification.md).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `npm` is missing or an engine error appears | Reopen PowerShell after installing Node 24 and check `node --version` and `npm.cmd --version`. A portable `bin/node.exe` can override the system version in the launcher. |
| A package cannot be found | Run both install commands from step 1. The demo uses the Express and WebSocket packages from the backend. |
| The browser shows only “PTT Backend is Running” | Build the frontend in step 5, then restart the backend. It checks for the build at startup. |
| `auth/unauthorized-domain` or the sign-in window closes | Confirm the current host is authorized in the same Firebase project, Google sign-in is enabled and the browser allows the sign-in popup. |
| Backend initialization or JSON parsing fails | Check that the server received one complete JSON object as described in step 3. Keep diagnostic output free of credential values. |
| Certificate warning or missing microphone | Use the trusted HTTPS address matching the certificate. Check site and OS microphone permission. Reissue the development certificate if the IP changed. |
| The QR code works only on the laptop | The demo is intentionally local. In live mode, check the hostname, Wi-Fi client isolation and the inbound port from a second device. |
| Students connect but cannot be heard | Verify floor ownership, hold the talk button, check **Enable speaker audio**, volume and audio output, and confirm the network permits WebRTC traffic. |
| Port already in use | Stop the previous process from its original terminal with Ctrl+C. For the demo, use the alternative port in step 2. |
