import { closeSocket, connectSocket, sendSocketMessage } from "../services/socket";
import {
  closeAllConnections,
  handleWebRTCSignal,
  initStudentConnection,
  setMicState,
  setStreamCallbacks,
} from "../services/webrtc";

export const initialSession = {
  phase: "connecting",
  speaker: null,
  hasFloor: false,
  talking: false,
  level: 0,
  audio: "idle",
  request: "idle",
  cooldown: 0,
  notice: "",
};

// Input events and socket messages can arrive before React renders again.
// Keep one synchronous snapshot per mounted student, never one per render.
export function createStudentSession(user, render) {
  let state = initialSession;
  let disposed = false;
  let connectionId = 0;
  let mediaId = 0;
  let input = null;
  let track = null;
  let connectionTimer;
  let replyTimer;
  let cooldownTimer;

  function update(changes) {
    if (disposed) return;
    state = { ...state, ...changes };
    render(state);
  }

  function stopAudio() {
    mediaId++;
    input = null;
    track?.removeEventListener?.("ended", deviceLost);
    track = null;
    setStreamCallbacks(null, null, null);
    if (state.talking) setMicState(false);
    closeAllConnections();
  }

  function clearSession() {
    clearTimeout(connectionTimer);
    clearTimeout(replyTimer);
    clearInterval(cooldownTimer);
    stopAudio();
  }

  function disconnect(notice = "Reconnect to return to the session.", phase = "disconnected") {
    connectionId++;
    clearSession();
    closeSocket();
    update({ ...initialSession, phase, notice });
  }

  function send(type) {
    if (state.phase !== "active") return false;
    if (sendSocketMessage(type)) return true;
    disconnect();
    return false;
  }

  function sendRequest(cancel = false) {
    if (state.phase !== "active" || state.hasFloor || state.cooldown) return;
    if (state.request !== (cancel ? "queued" : "idle")) return;
    clearTimeout(replyTimer);
    replyTimer = setTimeout(() => {
      disconnect("The session did not respond. Reconnect to check your request.");
    }, 10000);
    update({ request: cancel ? "cancelling" : "sending", notice: "" });
    send(cancel ? "cancel-request" : "request-to-speak");
  }

  // Only the input that started the hold may release it. Calling without a
  // source always mutes, including blur, tab hide and device loss.
  function release(source) {
    if (source !== undefined && source !== input) return;
    if (!state.talking) return;
    input = null;
    setMicState(false);
    update({ talking: false, level: 0 });
    send("finished-speaking");
  }

  function audioFailed(message) {
    release();
    if (state.phase !== "active") return;
    stopAudio();
    update({ audio: "failed", notice: message, request: state.request === "preparing" ? "idle" : state.request });
  }

  function deviceLost() {
    audioFailed("Microphone disconnected. Check your device and try again.");
  }

  // Permission belongs to an explicit user action, never to joining the room.
  // Even if a grant arrives during setup, an additional hold is required.
  async function prepareOrRequest() {
    if (disposed || state.phase !== "active" || state.cooldown ||
        state.audio === "starting" || state.audio === "negotiating") return;
    if (state.audio === "ready" && track?.readyState !== "ended") {
      sendRequest();
      return;
    }

    const id = ++mediaId;
    const shouldRequest = !state.hasFloor && state.request === "idle";
    update({ audio: "starting", notice: "", request: shouldRequest ? "preparing" : state.request });
    try {
      const stream = await initStudentConnection(user.uid, {
        onNegotiating: () => {
          if (id === mediaId) update({ audio: "negotiating" });
        },
        onFailure: () => {
          if (id === mediaId) audioFailed("Audio connection lost. Check your network and try again.");
        },
      });
      if (id !== mediaId) return;
      track = stream.getAudioTracks()[0];
      if (!track || track.readyState === "ended") {
        deviceLost();
        return;
      }
      track.addEventListener?.("ended", deviceLost);
      setStreamCallbacks(null, null, (uid, sample) => {
        if (id === mediaId && state.talking && uid === "me") {
          const level = Math.round(Math.min(1, Math.max(0, sample?.volume * 4)) * 100);
          if (Number.isFinite(level) && level !== state.level) update({ level });
        }
      });
      const pending = state.request === "preparing";
      update({ audio: "ready", request: pending ? "idle" : state.request });
      if (pending) sendRequest();
    } catch (error) {
      if (id !== mediaId) return;
      // Stale attempts were filtered by mediaId above. A current AbortError
      // can also mean that the browser could not load the audio worklet.
      if (error?.name === "NetworkError") {
        audioFailed("Could not connect to the lecturer’s audio. Check your network and try again.");
      } else if (error?.name === "NotAllowedError") {
        audioFailed("Allow microphone access in your browser, then try again.");
      } else {
        audioFailed("Microphone unavailable. Check the connection or audio device and try again.");
      }
    }
  }

  function press(source) {
    if (disposed || input !== null || state.phase !== "active" ||
        !state.hasFloor || state.audio !== "ready") return false;
    if (track?.readyState === "ended" || !setMicState(true)) {
      deviceLost();
      return false;
    }
    input = source;
    update({ talking: true, notice: "" });
    return send("speaking-started");
  }

  function cooldown(notice) {
    clearTimeout(replyTimer);
    clearInterval(cooldownTimer);
    update({ request: "idle", cooldown: 3, notice });
    const until = Date.now() + 3000;
    cooldownTimer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (!remaining) clearInterval(cooldownTimer);
      update({ cooldown: remaining, notice: remaining ? notice : "" });
    }, 1000);
  }

  function yieldFloor() {
    if (!state.hasFloor) return;
    release();
    if (!send("release-floor")) return;
    update({ hasFloor: false, speaker: null });
    cooldown("You released the floor.");
  }

  function changeSpeaker(speaker) {
    if (speaker?.uid === user.uid) {
      clearTimeout(replyTimer);
      clearInterval(cooldownTimer);
      update({ speaker, hasFloor: true, request: "idle", cooldown: 0 });
    } else {
      if (state.talking) setMicState(false);
      input = null;
      update({ speaker, hasFloor: false, talking: false, level: 0 });
    }
  }

  function receive({ type, payload }) {
    if (type === "system-error") {
      clearTimeout(replyTimer);
      if (/previous class has ended/i.test(String(payload))) {
        disconnect("The previous class has ended. Reconnect to join the new session.");
      } else if (/kicked|banned|denied|unauthorized|not authorized/i.test(String(payload))) {
        disconnect("Ask your lecturer to confirm your access before rejoining.", "blocked");
      } else if (state.phase !== "active") {
        disconnect("Unable to join. Please reconnect or sign in again.");
      } else {
        update({ request: "idle", notice: "The request failed. Please try again." });
      }
      return;
    }
    if (type === "system-session-status") {
      if (!payload?.active) {
        clearSession();
        update({ ...initialSession, phase: payload?.startedAt ? "paused" : "waiting" });
      } else if (state.phase !== "active") {
        update({ ...initialSession, phase: "active" });
      }
      return;
    }
    if (state.phase !== "active") return;

    switch (type) {
      case "system-speaker-update":
        changeSpeaker(payload?.speaker ?? null);
        break;
      case "system-speak-granted":
        changeSpeaker({ uid: user.uid });
        break;
      case "system-request-acknowledged":
        if (state.hasFloor || state.request === "cancelling") break;
        clearTimeout(replyTimer);
        update({ request: "queued", notice: "" });
        break;
      case "system-request-cancelled":
        if (!state.hasFloor) cooldown("Request cancelled.");
        break;
      case "system-request-removed":
      case "system-floor-busy":
        clearTimeout(replyTimer);
        update({
          request: "idle",
          notice: type === "system-floor-busy"
            ? "The floor is busy. Please try again."
            : "Your lecturer removed your request.",
        });
        break;
      case "webrtc-answer":
      case "webrtc-ice-candidate": {
        const id = mediaId;
        handleWebRTCSignal(type, payload).catch((error) => {
          if (id === mediaId && error?.name !== "AbortError") {
            audioFailed("Audio connection interrupted. Please try again.");
          }
        });
        break;
      }
    }
  }

  async function connect() {
    if (disposed) return;
    const id = ++connectionId;
    state = initialSession;
    render(state);
    connectionTimer = setTimeout(() => {
      if (id === connectionId) disconnect("Connection timed out. Check your network and try again.");
    }, 10000);
    try {
      const identity = await user.getIdToken();
      if (id !== connectionId) return;
      connectSocket(
        identity,
        (message) => { if (id === connectionId) receive(message); },
        () => { if (id === connectionId) disconnect(); },
        () => {
          if (id !== connectionId) return;
          clearTimeout(connectionTimer);
          if (state.phase === "connecting") update({ phase: "waiting" });
        },
        () => { if (id === connectionId) disconnect("Check your network and try again."); },
      );
    } catch {
      if (id === connectionId) disconnect("Unable to join. Please reconnect or sign in again.");
    }
  }

  const mute = () => release();
  const onVisibility = () => { if (document.hidden) mute(); };
  const onPageHide = () => disconnect();
  window.addEventListener("blur", mute);
  window.addEventListener("pagehide", onPageHide);
  document.addEventListener("visibilitychange", onVisibility);
  connect();

  return {
    connect,
    prepareOrRequest,
    press,
    release,
    yieldFloor,
    cancel: () => sendRequest(true),
    dispose() {
      disposed = true;
      window.removeEventListener("blur", mute);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      disconnect();
    },
  };
}
