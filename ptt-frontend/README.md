# VoxGate · UMPTT classroom

UMPTT lets students request a speaking turn and use push-to-talk. The lecturer controls the queue, listens to the current speaker and can review participation and connection quality.

## Try the local classroom

Use Node.js 24 with npm. Run these commands from the repository root on a fresh checkout. See the [complete setup guide](../SETUP.md) for Windows, Firebase and real devices.

```powershell
npm --prefix ptt-backend ci --ignore-scripts
npm --prefix ptt-frontend ci --ignore-scripts
npm --prefix ptt-frontend run demo
```

With dependencies already installed, only the last command is needed. Open [the role chooser](http://127.0.0.1:4180/) in Chrome. To use a different local port, run `npm --prefix ptt-frontend run demo -- 4181`. Stop the server with Ctrl+C.

1. Open Dr. Lee, Aya Tan and Ben Lim from the chooser. Each opens in a separate tab.
2. As Aya, choose **Request to Speak**. Hold the talk button, Space or Enter. Release to mute. Choose **Release Floor** to give up the turn.
3. While Aya has the floor, request a turn as Ben. On the lecturer dashboard, choose **Requests** and **Grant**. Ben must hold the button before transmitting.
4. Pause the room and refresh the lecturer tab. A quick refresh retains attendance and the pause. Resume, open **Statistics**, then check **System Health** or download the fictional class report.

The demo binds only to `127.0.0.1`. Its QR code points back to this computer. It uses fictional participants, a generated tone, local WebRTC peers and in-memory records. It disables device microphone and camera permissions, and it does not need Firebase, HTTPS setup, administrator privileges or firewall changes. The tone can be heard through the lecturer tab. Use its speaker button to mute playback.

## Test the changes

Run from the repository root.

```powershell
npm --prefix ptt-backend test -- --runInBand --runTestsByPath tests/stats.test.js tests/websocket.test.js tests/classroom.integration.test.js tests/setup.test.js tests/liveServer.test.js tests/classroomAccess.test.js
npm --prefix ptt-frontend test
npm --prefix ptt-frontend run lint
npm --prefix ptt-frontend run demo:build
```

The demo bundle uses a separate in-memory Vite build. Its test identities and audio adapter are confined to that build. For a live classroom, run `npm --prefix ptt-frontend run build` and `npm --prefix ptt-backend run setup`. Open [VoxGate setup](http://127.0.0.1:4182/) to enter Firebase web settings and lecturer addresses. Google sign-in is configured at runtime. Use the [phone and network checklist](../SETUP.md#7-check-a-live-classroom) before teaching.

See the [review plan](../docs/classroom-review.md) and [verification notes](../docs/verification.md) for reproducible findings and release checks.
