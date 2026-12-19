# Classroom verification

The [review plan](classroom-review.md) uses `f1095fb` as its baseline. The work is on `codex/umptt-review`. See [the demo instructions](../ptt-frontend/README.md) to repeat the walkthrough.

## What changed for people in the room

| Scenario | Initial experience | Verified behavior |
| --- | --- | --- |
| Two students request the microphone | Duplicate requests skewed reporting and a granted student could stay in the queue. | A duplicate from Ben counts once. Granting him the floor removes the queue entry and mutes Aya. A late grant cannot revive a cancelled request. |
| A student waits for audio | A sent offer could appear ready while the connection was still incomplete. | The student sees a connecting state. A separate action is needed to transmit after a grant. Releasing, losing focus, pausing or disconnecting mutes the student. |
| A lecturer pauses or reloads | The class could reopen against the lecturer’s intent. A new class could inherit attendance. | A same-lecturer reconnect within 10 seconds keeps the timer, attendance, bans and pause. A changed lecturer or expired session starts fresh. Previous participants receive an explicit rejoin action. |
| A lecturer opens statistics | Missing samples could look like measurements. Jitter used the wrong value. | Zero and missing data are distinct. Network round trip, audio round trip and peak jitter use independent samples. The lecturer must own the requested report. |
| A student uses a small screen | The assistant could cover a microphone control. | At 360 × 780 the assistant has a separate row. The request, talk and release buttons stayed visible, with keyboard focus restored to the talk button. |

## Checks completed

The [setup guide](../SETUP.md) was checked from a fresh, scoped copy on Windows using Node 24.20.0 and npm 11.19.0. Both lockfile installs completed with lifecycle scripts disabled and a populated offline package cache. The documented test, lint and demo build commands passed. The alternate-port command served the role chooser, logo and audio worklet on port 4181.

| Check | Result |
| --- | --- |
| Jest | 42 tests passed across room transitions, storage, statistics, role checks and HTTP/WebSocket integration. |
| Vitest | 101 tests passed across 12 files, including media setup and cleanup, socket replacement, the audio processor, keyboard input, reconnect, playback, analytics and preferences. |
| ESLint and syntax | Scoped frontend JavaScript, JSX and the demo server passed. Nine backend JavaScript files passed Node syntax checks. The tooling reported old browser compatibility data and deprecation notices for inflight, glob 7 and jpeg-exif. |
| Local build | Vite compiled the React app with demo adapters and the real classroom services. The worklet and logo returned HTTP 200. |
| Chrome | Three tabs exercised a lecturer, both students, queue handoff, cancellation, removal, kick, rejoin, pause, resume, QR enlargement, theme controls and analytics. The clean retest recorded no page errors or warnings. |
| HTTP reports | An owner received a complete PDF. A 75-student fictional roster produced at least four pages. Unauthenticated, student and other-lecturer requests could not retrieve private session data. |

## Code review after implementation

Three agents reviewed the server, student interaction and audio transport, then checked other parts of the implementation. Their second pass caught stale grants, unintended resume, stale rosters after host changes, pending downloads after disconnect and premature microphone readiness.

### gstack pre-landing review

The review used the [gstack review workflow](https://github.com/garrytan/gstack/blob/a3bc7ef01d78d38871ce38a06f0d6a465d2b0a0d/review/SKILL.md) and its local scope selector, test-change inspection and evidence gate. The comparison used an isolated copy of the selected application, test and documentation files against the same paths at `f1095fb`. No code was sent to an outside reviewer.

The first evidence check classified one blocking demo issue and one informational UI issue. Both were fixed and retested.

| Finding | Change and proof |
| --- | --- |
| After dashboard navigation, refresh returned the lecturer to the role chooser. | Demo navigation now keeps the role in the URL. Refreshing Statistics in Chrome retained the session ID, roster, and pause. Regular application routes are unchanged. |
| The student saw the waiting screen while the lecturer was present and paused. | The server’s session start time now distinguishes a pause from a missing lecturer. Chrome and a regression test verified both states. |

**Test changes.** Replaced the original socket, WebRTC, audio processor, statistics and room tests with checks for observable behavior. Verified immediate and batched writes with a simulated storage adapter. Added loopback requests and real PDF generation to supplement mocks. No tests were disabled as part of the fixes.

**Edge cases.** Reviewed empty classes, zero samples, a participant leaving during confirmation, a hold interrupted by a device failure, a missed heartbeat, replaced connections, an unfinished snapshot after restart and the exact 10-second resume boundary. The server now releases a silent peer after an unanswered protocol ping. Synthetic tests cover the cleanup.

## What still needs a deployment check

The demo uses generated audio and fictional identities on one computer. The full production launcher, real Firebase accounts, local certificate files, production records, firewall rules and physical microphones were outside the check. A real-device pilot should cover a lecturer laptop and two phones on the intended network, permission denial, headset changes, sleeping and waking a device, and intelligibility at the back of a room.

The project’s existing Gmail lecturer allowance and single-session retention policy were preserved. Confirm those choices before opening the service to a wider audience. The [live classroom checklist](../SETUP.md#7-check-a-live-classroom) covers the remaining device and deployment checks.
