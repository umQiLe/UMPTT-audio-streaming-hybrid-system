# VoxGate · UMPTT setup guide

## Restart a saved classroom

1. Open your local project folder and double-click **[LAUNCH_PTT.bat](LAUNCH_PTT.bat)**. Keep its terminal open. If you prefer PowerShell, run `.\LAUNCH_PTT.bat` from that folder.
2. On the host computer, open [VoxGate setup](http://127.0.0.1:4182/) if it did not open automatically. Choose **Start saved classroom**. The blank form is intentional. It does not show previously saved values.
3. Choose **Open classroom** and use your lecturer Google account. Wait for **Hosting** in the console and **Live** on the dashboard. For network classes, share the QR code shown on the dashboard.

If there are no saved settings yet, [configure Firebase](#3-configure-firebase-for-a-live-classroom) and choose **Save & start**. If setup says **Build required**, [build the frontend](#5-build-and-start-a-live-classroom). A normal restart needs neither a reinstall nor a rebuild.

**To shut down**, select **Stop classroom**, confirm, then **Close launcher**. If no class is running, choose **Close launcher** directly. You can also press Ctrl+C in the launcher terminal to shut down both servers. Closing the tab alone leaves them running. Saved settings remain available the next time you open the launcher.

## Choose your setup

**For a quick trial**, follow steps 1 and 2. You can exercise the student controls, lecturer dashboard, WebRTC and PDF reports on one computer.

**For a real classroom**, follow steps 1, 3, 4, 5 and 7. Use the host console to enter your Firebase web settings. A phone test also needs trusted HTTPS and a suitable network. Step 6 explains the optional Windows launchers.

All PowerShell commands start at the repository root unless a block changes directory. On macOS or Linux, use `npm` in place of `npm.cmd` for the local demo. The Windows launchers require Windows.

## 1. Get the project and install dependencies

Install [Git](https://git-scm.com/downloads) and [Node.js 24 with npm](https://nodejs.org/en/download). Use a current Chrome browser. The locked Vite and jsdom versions require a newer runtime than Node 18. The verification run used Node 24.20.0 on Windows.

For a new checkout, open PowerShell in the folder where you keep projects.

```powershell
git clone https://github.com/umQiLe/UMPTT-audio-streaming-hybrid-system.git UMPTT
Set-Location .\UMPTT
```

Already have the project? Open the folder containing `ptt-frontend` and `ptt-backend`. Skip the clone. Use the revision that includes the local setup console and the live Firebase modules.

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

Use a Firebase project that you manage. Sign-in requires internet access on both the host and the clients.

1. In the [Firebase console](https://console.firebase.google.com/), select the project. Open **Project settings → General → Your apps**. Select the web app or register one with the **Web** icon. Under **SDK setup and configuration**, choose **Config**. See [Firebase web app registration](https://firebase.google.com/docs/web/setup).
2. Open **Authentication → Sign-in method**, enable **Google**, select a support email and save. See [Google sign-in for the web](https://firebase.google.com/docs/auth/web/google-signin).
3. Under **Authentication → Settings → Authorized domains**, add `localhost` for a local test and the exact hostname students will open for a network class. Use the bare hostname. If you use `127.0.0.1` for development, authorize it separately.
4. Build and open setup as described in [step 5](#5-build-and-start-a-live-classroom). In **Connect Firebase**, choose **Paste the web config snippet → Fill fields**, or enter these values individually.

| Setup field | Web configuration field | What to enter |
| --- | --- | --- |
| Web API key | `apiKey` | The browser key for this Firebase web app. |
| Project ID | `projectId` | The project’s lowercase ID. The server uses it to verify the intended project. |
| Web App ID | `appId` | The web app identifier containing `:web:`. |
| Auth domain | `authDomain` | Leave blank for `<project-id>.firebaseapp.com` or provide the configured custom sign-in hostname. |

Keep all four values from the same [Firebase web configuration](https://firebase.google.com/docs/web/learn-more#config-object). The browser receives them from `/api/classroom/config`. The web API key identifies the Firebase project. Review [Firebase’s guidance on API key restrictions](https://firebase.google.com/docs/projects/api-keys) for your approved browser origins and required APIs.

**Never paste a service-account JSON file, private key or OAuth client secret.** The backend uses an [explicit Firebase project ID for ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens). It needs outbound access to Google’s public signing keys. The live launcher does not load old environment files or service-account JSON. Existing users should re-enter only their web app settings and lecturer addresses.

### Who may join

- **Lecturers** must use verified Google accounts ending in `@um.edu.my` or `@gmail.com`, and their complete email must be listed in **Classroom access**. Enter multiple addresses on separate lines or separated by commas. Only one lecturer can host the room at once.
- **Students** must use verified Google accounts ending in `@siswa.um.edu.my` or `@siswa-old.um.edu.my`. Anyone meeting this rule who can reach the classroom may join. Use a suitable network for the class.
- The server checks role eligibility for the dashboard, WebSocket connection and report requests. Only the owning lecturer can retrieve a session report. The public web configuration excludes the lecturer list.

## 4. Prepare HTTPS and connectivity

For the initial test choose **This computer**. Only the host can open [the local classroom](http://localhost:8081/). The browser supports microphone access on localhost. For other devices use trusted HTTPS, as described in [MDN’s microphone requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#security).

For **Classroom network · HTTPS** complete these steps before inviting students.

1. Choose a stable DNS hostname that resolves to the host on the classroom network. An IPv4 address is also supported if Firebase authorizes it and the certificate includes that IP address. Add the hostname or IP to Firebase Authorized domains.
2. Obtain a certificate for that name from a certificate authority trusted by every participating device. Place the PEM certificate chain, leaf first, at `ptt-backend/cert.pem` and the matching server key at `ptt-backend/key.pem`. Restrict access to the key to the server operator. Never share the key with participants.
3. Enter only the hostname or address in setup. The server checks the name, date range and key pair. The device must also trust the certificate chain. Fix browser certificate warnings before trying the microphone.
4. Allow TCP 8081 from the intended network under your organization’s network policy. The HTTPS server listens on all IPv4 interfaces in this mode. Keep the setup port 4182 private. The launcher does not install certificates or edit firewall rules.
5. Check that client devices can reach each other for WebRTC. Isolated guest Wi-Fi and restrictive NAT can prevent audio even when the dashboard works. This version uses STUN and direct peer audio, with no TURN relay. Verify audio on the target network before class.

## 5. Build and start a live classroom

Build once after installation and again after browser code changes.

```powershell
npm.cmd --prefix ptt-frontend run build
npm.cmd --prefix ptt-backend run setup
```

Open the [VoxGate host console](http://127.0.0.1:4182/) on the host computer. Use the exact loopback address. The console listens only there. Opening it checks the build and the running classroom status, without loading saved settings.

1. Complete **Connect Firebase** with the web fields from step 3.
2. Under **Classroom access**, enter the lecturer list. For the first test, select **This computer**. For a class with phones, select **Classroom network · HTTPS** after completing step 4.
3. Check the project, lecturer addresses and classroom URL. Select **Save & start** or **Save only**. If settings exist, confirm replacement only when you intend to change them.
4. Select **Open classroom** and sign in as a listed lecturer. The launcher shows **Waiting for sign-in** until the server verifies the account and registers the lecturer. **Hosting** means the lecturer is connected. The student count updates automatically.
5. Keep the launcher terminal open. Select **Stop classroom** to disconnect everyone while keeping setup open. After stopping the classroom, select **Close launcher** to shut down setup. You can also use Ctrl+C in its terminal to close both servers.

If startup fails after saving, fix the problem and choose **Start saved classroom** to retry. See [Restart a saved classroom](#restart-a-saved-classroom) for future sessions. To change the project, host or lecturer list, stop the classroom, fill in all fields again and confirm replacement. Web setting changes do not require rebuilding the browser bundle.

Settings are stored as plain JSON at `ptt-backend/data/classroom.json` on the host. Git ignores the file. Limit access to the host account and the data directory. Avoid sharing this folder and the browser’s saved sign-in on a public computer. The console never fills the form from saved values.

## 6. Windows launchers and development

| Command from repository root | Result |
| --- | --- |
| `.\LAUNCH_PTT.bat` | Opens the local setup page in your default browser. The batch file prefers `bin/node.exe` if present and otherwise uses system Node. |
| `npm.cmd --prefix ptt-backend run setup` or `npm.cmd --prefix ptt-backend run serve` | Starts the same setup console. Open [127.0.0.1:4182](http://127.0.0.1:4182/) manually. |
| `npm.cmd --prefix ptt-backend start` or `node .\ptt-backend\serve_prod.js` | Starts the saved classroom directly, without the setup console. |

Use only one running classroom per host. Start with the build and saved **This computer** settings from step 5. For local hot reload, stop the running classroom, then open two terminals.

```powershell
# Terminal 1
npm.cmd --prefix ptt-backend run dev
```

```powershell
# Terminal 2
npm.cmd --prefix ptt-frontend run dev
```

Open [the local Vite server](http://127.0.0.1:5173/). Its API and WebSocket requests go to the local classroom on port 8081. The development server is loopback-only. To test phones, rebuild and use classroom HTTPS mode on port 8081.

## 7. Check a live classroom

A successful build or an `ok` response from `/api/health` confirms only that the server can respond. Before teaching, verify the following on the intended network.

- [ ] Sign in with a listed lecturer Google account. Confirm **Live** on the dashboard and **Hosting** in setup. Check the displayed QR code points to the correct HTTPS address.
- [ ] Use another browser profile with an unlisted Google account. Check it cannot host the classroom or open a report.
- [ ] Join from a student phone. Request a turn and allow microphone access. Wait for **Hold to Talk**. Hold for two seconds and verify speech through the laptop’s speaker. If prompted, choose **Enable speaker audio** on the laptop.
- [ ] Release to mute. Select **Release Floor** to give up the turn. Test permission denial, retry, screen lock and reconnect.
- [ ] Join from a second phone. Queue a request and let the lecturer grant it. Confirm the first phone goes silent. Pause and resume the room. The pause must clear open requests and microphone access.
- [ ] Check **Statistics** and **System Health** and download a complete PDF. Verify speaking times and the roster before ending the class. Store the report according to classroom policy.

A reconnect by the same lecturer within 10 seconds can resume a class. A different lecturer or expired session starts a fresh roster. The live server keeps only the most recent class in `ptt-backend/data/sessions.json`. Starting another class replaces that record. Attendance, speaking events and quality samples can identify participants. Audio travels between WebRTC peers and the classroom server does not record it.

Students can enable the optional animated assistant in **Profile and settings → Settings → Assistant**. On first use in a production classroom, the assistant is off to save network bandwidth.

## 8. Run the checks

```powershell
npm.cmd --prefix ptt-backend test -- --runInBand --runTestsByPath tests/stats.test.js tests/websocket.test.js tests/classroom.integration.test.js tests/setup.test.js tests/liveServer.test.js tests/classroomAccess.test.js
npm.cmd --prefix ptt-frontend test
npm.cmd --prefix ptt-frontend run lint
npm.cmd --prefix ptt-frontend run demo:build
npm.cmd --prefix ptt-frontend run build
```

The backend tests use loopback servers, generated web fixtures, fictional profiles, simulated Firebase verification and in-memory classroom records. The last two commands check the demo and production bundles. See the [verification notes](docs/verification.md) for results and remaining device checks.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The launcher cannot find Node or a package | Install Node 24, reopen PowerShell, and run both install commands in step 1. Check whether a portable Node executable overrides the system version. |
| Setup shows **Build required** | Run the browser build in step 5. A complete output includes the Vite manifest, browser assets, logo and audio worklet. Refresh setup. |
| No saved classroom or settings invalid | Enter the full web configuration and lecturer list. Select **Save & start**. Confirm replacement if prompted. |
| Port 4182 or 8081 is busy | Close the earlier launcher or classroom from its original terminal. Keep other programs’ ports in use until you know which process owns them. |
| Sign-in popup closes or the hostname is rejected | Confirm the exact hostname is authorized, Google is enabled in the same project, and pop-ups are allowed. Check the web key’s allowed origins. |
| Google sign-in succeeds but the account cannot join | Check verified email, account domain and the complete lecturer address. For a network failure check the server’s internet connection, time and project ID. |
| Missing certificate or browser trust warning | Check the hostname, certificate dates, matching key, full chain and device trust. Use localhost for a host-only trial. |
| The QR link works only on the laptop | Choose the HTTPS network mode and check name resolution, Wi-Fi isolation and TCP 8081 from the phone. |
| Students connect but cannot be heard | Check browser and OS microphone permissions, floor ownership, the hold control, lecturer volume and speaker playback. Check that Wi-Fi permits WebRTC between devices. |
