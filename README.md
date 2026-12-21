# VoxGate · UMPTT

**WebRTC-Based Classroom Push-to-Talk System with Real-Time Floor Control**

VoxGate supports classroom discussion at Universiti Malaya. Students request a speaking turn from a phone or laptop. One lecturer manages the queue, listens to the current speaker and downloads the participation report. WebSockets carry room events and WebRTC carries the audio.

**[Setup guide](SETUP.md)** · [Classroom review](docs/classroom-review.md) · [Verification and release checks](docs/verification.md)

## Start VoxGate again on Windows

In your local project folder, **double-click [LAUNCH_PTT.bat](LAUNCH_PTT.bat)**. Keep the launcher window open. If your browser doesn’t open automatically, visit [VoxGate setup on this computer](http://127.0.0.1:4182/).

1. Select **Start saved classroom**. If you haven’t saved settings yet, enter your [Firebase web settings](SETUP.md#3-configure-firebase-for-a-live-classroom) and lecturer email, then choose **Save & start**.
2. Select **Open classroom** and sign in with a listed lecturer account. Look for **Hosting** in setup and **Live** on the dashboard.
3. In classroom network mode, share the QR code from the lecturer dashboard. The setup link works only on the host computer.

**To stop**, select **Stop classroom** and confirm, then select **Close launcher**. If the classroom is already stopped, go straight to **Close launcher**. Closing a browser tab alone leaves the server running. Your saved settings stay on this computer.

Prefer PowerShell? Run this command in the project folder, then open [http://127.0.0.1:4182/](http://127.0.0.1:4182/).

```powershell
npm.cmd --prefix ptt-backend run setup
```

[More launch options](SETUP.md#6-windows-launchers-and-development) · [First-time setup](#first-time-setup)

## First-time setup

On a fresh checkout, install [Node.js 24 with npm](https://nodejs.org/en/download) and run these commands in PowerShell at the repository root.

```powershell
npm.cmd --prefix ptt-backend ci --ignore-scripts
npm.cmd --prefix ptt-frontend ci --ignore-scripts
npm.cmd --prefix ptt-frontend run build
.\LAUNCH_PTT.bat
```

1. Open the [local host console](http://127.0.0.1:4182/). In [Firebase Console](https://console.firebase.google.com/), go to **Project settings → General → Your apps → Web**. Paste your Firebase **web** configuration or enter the Web API key, Project ID and Web App ID. Leave the auth domain blank for the default. Never enter a service-account key.
2. Add your lecturer Google address and choose **This computer** for the first sign-in. Enable Google in Firebase Authentication and authorize `localhost`.
3. Choose **Save & start**, then **Open classroom**. After a lecturer signs in, the console shows **Hosting**. For phones, follow the [network and HTTPS steps](SETUP.md#4-prepare-https-and-connectivity) and [live checklist](SETUP.md#7-check-a-live-classroom).

## Try a class without Firebase

With dependencies installed, run `npm.cmd --prefix ptt-frontend run demo`. Open the [local role chooser](http://127.0.0.1:4180/) in Chrome. Open **Dr. Lee**, **Aya Tan** and **Ben Lim** in separate tabs. Request a turn as Aya, request again as Ben, then choose **Requests → Grant** on Dr. Lee’s dashboard. Hold the talk button to transmit, release it to mute. Press Ctrl+C in the terminal to stop.

The [demo](ptt-frontend/README.md) uses fictional accounts, generated audio and in-memory attendance. No accounts, microphone, certificates or firewall changes are needed.

## Project layout

- [Frontend](ptt-frontend/) contains the React interface, WebRTC audio, tests and demo adapters.
- [Backend](ptt-backend/) contains the local setup console, classroom server, room controls, statistics and PDF reports.
- [Release checks](SETUP.md#8-run-the-checks) cover the two packages and the integrated server.
