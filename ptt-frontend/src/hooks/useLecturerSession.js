import { useState, useEffect } from "react";
import {
  connectSocket,
  sendSocketMessage,
  closeSocket,
} from "../services/socket";
import {
  initHostMode,
  handleWebRTCSignal,
  closeAllConnections,
  setStreamCallbacks,
  removePeer,
} from "../services/webrtc";
import { toast } from "sonner";
import { readPreference } from "../lib/preferences";

// --- Helper: Notification Sound ---
// Plays a subtle "ding" sound using the Web Audio API to notify the lecturer of events (e.g., student requests).
const playNotificationSound = () => {
  // Respect user preference for sound
  const soundEnabled =
    readPreference("lecturer_sound_enabled") !== "false";
  if (!soundEnabled) return;

  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    const ctx = new AudioContext();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    // Sound configuration: Sine wave at C6 (1046.50 Hz)
    osc.type = "sine";
    osc.frequency.setValueAtTime(1046.5, now);

    // Envelope: Fast attack, exponential decay for a pleasant "ping"
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.1, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    osc.start(now);
    osc.stop(now + 0.5);

    // Cleanup audio context after playback
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Silently fail if autoplay policy blocks the sound
  }
};

const initialRoom = {
  speaker: null,
  lanIP: null,
  participants: [],
  requestQueue: [],
  bannedList: [],
  status: "connecting",
  error: "",
  sessionStartTime: null,
};

export function useLecturerSession(user) {
  const [room, setRoom] = useState(initialRoom);
  const [attempt, setAttempt] = useState(0);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [audioLevel, setAudioLevel] = useState(0);

  useEffect(() => {
    let disposed = false;
    let registrationSent = false;
    let acknowledged = false;
    let live = false;
    let speakingUid = null;
    let members = new Set();
    const patch = (values) => setRoom((prev) => ({ ...prev, ...values }));

    function dispose() {
      disposed = true;
      clearTimeout(timeout);
      setStreamCallbacks(null, null, null, null);
      closeSocket();
      closeAllConnections();
    }

    function fail(error) {
      if (disposed) return;
      dispose();
      setRoom({ ...initialRoom, status: "offline", error });
      setRemoteStreams({});
      setAudioLevel(0);
    }

    const timeout = setTimeout(() => fail("The classroom took too long to respond."), 10000);

    setStreamCallbacks(
      (uid, stream) => {
        if (!disposed && live && members.has(uid)) {
          setRemoteStreams((prev) => ({ ...prev, [uid]: stream }));
        }
      },
      (uid) => {
        if (disposed) return;
        if (uid === speakingUid) setAudioLevel(0);
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      },
      (uid, level) => {
        if (!disposed && live && members.has(uid) && speakingUid === uid) {
          setAudioLevel(Math.min(100, Math.max(0, Math.round(level * 100 / 255))));
        }
      },
      () => speakingUid,
    );

    const receive = ({ type, payload, from }) => {
      if (disposed) return;
      switch (type) {
        case "system-welcome":
          if (registrationSent) break;
          registrationSent = true;
          initHostMode();
          patch({ lanIP: payload.serverIP });
          if (!sendSocketMessage("register-as-host")) fail("Could not register this classroom. Please reconnect.");
          break;
        case "system-session-status": {
          // The initial greeting precedes host registration. Wait for the
          // server's acknowledgement before exposing moderation controls.
          if (!registrationSent) break;
          acknowledged = true;
          live = payload.active === true;
          clearTimeout(timeout);
          if (!payload.active) {
            initHostMode();
            speakingUid = null;
            setAudioLevel(0);
            setRemoteStreams({});
          }
          const startedAt = Date.parse(payload.startedAt);
          const now = Date.now();
          setRoom((prev) => ({
            ...prev,
            status: payload.active ? "live" : "paused",
            sessionStartTime: Number.isFinite(startedAt) ? startedAt : prev.sessionStartTime ?? now,
            ...(!payload.active && { speaker: null, requestQueue: [] }),
          }));
          break;
        }
        case "system-student-request":
          if (!live) break;
          toast.info(`${payload.name || payload.email || "A student"} requested to speak`);
          playNotificationSound();
          break;
        case "system-request-queue":
          patch({ requestQueue: live ? payload.queue ?? [] : [] });
          break;
        case "system-speaker-update":
          if (!live) break;
          speakingUid = payload.speaker?.uid ?? null;
          setAudioLevel(0);
          patch({ speaker: payload.speaker ?? null });
          break;
        case "system-participant-list": {
          const participants = payload.participants ?? [];
          const next = new Set(participants.map((p) => p.uid));
          members.forEach((uid) => {
            if (!next.has(uid)) removePeer(uid);
          });
          members = next;
          patch({ participants });
          break;
        }
        case "system-banned-list":
          patch({ bannedList: payload.bannedList ?? [] });
          break;
        case "webrtc-offer":
        case "webrtc-ice-candidate":
          if (!live || !members.has(from)) break;
          handleWebRTCSignal(type, payload, from).catch(() => {
            if (!disposed) toast.error("Audio connection failed. Ask the student to reconnect.");
          });
          break;
        case "system-error":
          if (acknowledged) toast.error(payload);
          else fail(payload);
          break;
      }
    };

    user.getIdToken().then((proof) => {
      if (!disposed) connectSocket(proof, receive, () => fail("Connection lost. Rejoin to continue."));
    }).catch(() => fail("Could not connect. Check your sign-in and try again."));

    return dispose;
  }, [user, attempt]);

  const isConnected = room.status === "live" || room.status === "paused";
  const send = (type, payload) => {
    if (!isConnected || !sendSocketMessage(type, payload)) {
      toast.error("Disconnected. Rejoin before changing the classroom.");
    }
  };

  return {
    ...room,
    isConnected,
    isActive: room.status === "live",
    remoteStreams,
    audioLevel,
    reconnect() {
      setRoom(initialRoom);
      setAttempt((n) => n + 1);
    },
    handleKick: (uid) => send("admin-kick-user", { uid }),
    handleRemoveRequest: (uid) => send("admin-remove-request", { uid }),
    handleGrant: (uid) => send("admin-grant-floor", { uid }),
    handleUnban: (uid) => send("admin-unkick-user", { uid }),
    handleToggle: () => send("admin-toggle-session", { active: room.status === "paused" }),
    handleForceRelease: () => send("admin-release-floor"),
  };
}
