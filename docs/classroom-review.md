# UMPTT classroom review and refinement plan

The aim is to let a lecturer manage a busy room without losing a request, leaving a microphone open, or misreading a report. The reference build is `main` at `f1095fb`. All scenarios use synthetic participants.

Follow the [setup guide](../SETUP.md) to reproduce the scenarios and compare them with the [verification results](verification.md).

## What the first pass found

| Priority | Experience and evidence | Change | Acceptance check |
| --- | --- | --- | --- |
| P0 | In the baseline simulation, A got the floor, B requested twice and the lecturer granted B. B remained in the queue. The log had three requests and one grant. Pausing left B as speaker. | Consolidate grants, releases and session cleanup in the room service. Add a visible grant control. | Two distinct requests, two grants, no stale queue entry. Pause, kick or disconnect ends the active turn. |
| P0 | A delayed microphone setup could finish after the student let go. The original capture stream could survive cleanup. | Give capture one owner and cancel late operations. Gate lecturer playback to the selected speaker. | Release, cancel, focus loss, pause and disconnect mute immediately. Denied permission can be retried. |
| P0 | Lecturer controls depended on the client choosing the correct role. Reports contained individual student details without checking the requesting lecturer. | Enforce the existing role rules at the service boundary and verify report ownership. | Missing and unknown identities fail closed. Only the owning lecturer can retrieve a session or PDF. |
| P1 | Early network candidates could be lost. A replaced connection could stop the new connection's heartbeat. | Buffer early candidates, dispose old peers and isolate connection callbacks. | Exercise both offer and answer orderings, overlapping connects and delayed close events. |
| P1 | The health panel displayed peak audio round-trip time as jitter. No sample appeared equivalent to a measured zero. | Separate the metrics, preserve zero and distinguish missing samples. | A 92 ms round trip and 4 ms jitter display separately, even after an event-only minute. |
| P1 | Searching the queue renumbered it. A student could be removed from the queue but the UI lacked an explicit handoff. Joining depended on an external QR service. | Preserve queue positions, offer direct moderation, generate QR locally and improve keyboard, mobile and retry states. | Filter the list, grant a request, pause and resume, and check desktop and narrow screens. |

## Verification order

1. Preserve a scoped baseline and reproduce the two-student handoff.
2. Run the revised services against deterministic in-memory records and real loopback sockets. Compare events and statistics.
3. Exercise the real React interface with synthetic identities and generated audio. Keep production Firebase, device microphones, firewall rules, TLS material and live classroom records out of this run.
4. Run scoped automated tests, a frontend bundle check, lint and a separate gstack pre-landing review. Retest each issue found.
5. Keep deployment, real identity verification and a physical multi-device audio check separate from the local results.

## Decisions for the next release

Keep the current student and lecturer domain rules in this update, including the existing Gmail lecturer exception. Before a public rollout, confirm whether that exception is still needed. Confirm the current-session-only retention policy with the project owner before adding historical reports.
