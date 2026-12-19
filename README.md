# UMPTT · Classroom push-to-talk

Students request a turn from their phones or laptops. The lecturer manages the queue, hears the current speaker, and can download a participation report. WebSockets carry room events and WebRTC carries the audio.

**[Complete setup guide](SETUP.md)** · [Classroom review](docs/classroom-review.md) · [Verification results](docs/verification.md)

## Try it on one computer

Use [Node.js 24 with npm](https://nodejs.org/en/download). In PowerShell, open the repository root, the folder containing both `ptt-backend` and `ptt-frontend`. For a fresh checkout, install both packages and start the demo.

```powershell
npm.cmd --prefix ptt-backend ci --ignore-scripts
npm.cmd --prefix ptt-frontend ci --ignore-scripts
npm.cmd --prefix ptt-frontend run demo
```

Open [the role chooser](http://127.0.0.1:4180/) in Chrome. Open **Dr. Lee**, **Aya Tan** and **Ben Lim** in separate tabs. Request a turn as Aya, request again as Ben, then choose **Requests → Grant** on Dr. Lee’s dashboard. Hold the talk button to transmit and release it to mute. Press Ctrl+C in the terminal to stop.

The demo stays on this computer. It uses fictional accounts, generated audio and in-memory attendance. You can run it without Firebase, a microphone, certificates, administrator access or firewall changes.

## Choose a setup

| Goal | Start here | Browser address |
| --- | --- | --- |
| Test the queue and reports locally | [Local demo](SETUP.md#2-run-the-local-demo) | `http://127.0.0.1:4180/` |
| Connect real devices | [Live classroom](SETUP.md#3-configure-firebase-for-a-live-classroom) | `https://<classroom-host>:8081/` |
| Develop with hot reload on Windows | [Windows launchers](SETUP.md#6-windows-launchers-and-development) | `https://<lan-ip>:5173/` |
| Run the automated checks | [Tests and troubleshooting](SETUP.md#8-run-the-checks) | No running classroom required |

The Windows batch launcher expects an existing frontend build. Both Windows launchers can change firewall rules. Read the [launch notes](SETUP.md#6-windows-launchers-and-development) before running either.

## Project layout

- [`ptt-frontend/`](ptt-frontend/) contains the React interface, browser audio, tests and [local demo](ptt-frontend/demo/).
- [`ptt-backend/`](ptt-backend/) contains the Express server, WebSocket room, Firebase verification, statistics and PDF generation.
- [`docs/`](docs/) contains review findings and verification notes.
