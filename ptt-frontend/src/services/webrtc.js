import { sendSocketMessage } from "./socket";
import { captureAudio, createPeer } from "./media.js";

const HOST = "HOST_TARGET";
const rtcConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const peers = new Map();
const iceQueues = new Map();
let hostMode = false;
let student = null;
let hostContext = null;
let statsInterval = null;
let onStreamAdded, onStreamRemoved, onVolumeChange, getSpeaker;
let meterLoop = null;

export const setStreamCallbacks = (add, remove, volume, currentSpeaker = null) => {
  onStreamAdded = add;
  onStreamRemoved = remove;
  onVolumeChange = volume;
  getSpeaker = currentSpeaker;
};

const newContext = () => new (window.AudioContext || window.webkitAudioContext)();

export const getAudioContext = () => {
  if (!hostContext || hostContext.state === "closed") hostContext = newContext();
  return hostContext;
};

function resumeContext(context) {
  if (context.state === "suspended" || context.state === "interrupted") {
    // Autoplay may require another gesture. Retry on the next press.
    context.resume().catch(() => {});
  }
}

function stopTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

function isCurrent(peer) {
  return peers.get(peer.uid) === peer;
}

export const removePeer = (uid) => {
  iceQueues.delete(uid);
  const peer = peers.get(uid);
  if (!peer) return;
  peers.delete(uid);
  peer.pc.ontrack = peer.pc.onicecandidate = null;
  peer.stopWatching?.();
  clearMeter(peer);
  peer.pc.close();
  if (meterLoop && ![...peers.values()].some((other) => other.stream)) {
    cancelAnimationFrame(meterLoop.frame);
    meterLoop = null;
  }
  if (peers.size === 0) {
    clearInterval(statsInterval);
    statsInterval = null;
  }
  if (peer.stream) onStreamRemoved?.(uid);
};

export const closeAllConnections = () => {
  // Invalidate the attempt before releasing resources. A permission prompt can
  // finish after the student has left, or after another session has started.
  const previous = student;
  student = null;
  hostMode = false;
  if (previous?.vad) {
    previous.vad.port.onmessage = null;
    previous.vad.port.close?.();
  }
  stopTracks(previous?.raw);
  stopTracks(previous?.processed);
  previous?.context?.close();
  for (const uid of peers.keys()) removePeer(uid);
  iceQueues.clear();
  hostContext?.close();
  hostContext = null;
};

export const initHostMode = () => {
  closeAllConnections();
  hostMode = true;
};

async function acquireMic(session) {
  const raw = await captureAudio({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
      channelCount: 1,
      sampleRate: 48000,
    },
    video: false,
  });
  if (student !== session) return stopTracks(raw);
  session.raw = raw;
  // Keep the local input silent while negotiating, queued or between holds.
  // The outgoing track is gated independently below.
  raw.getAudioTracks().forEach((track) => { track.enabled = false; });
}

function buildAudioGraph(session) {
  const { context, raw } = session;
  const mic = context.createMediaStreamSource(raw);
  const highPass = context.createBiquadFilter();
  highPass.type = "highpass";
  highPass.frequency.value = 150;
  const lowPass = context.createBiquadFilter();
  lowPass.type = "lowpass";
  lowPass.frequency.value = 4000;
  const gain = context.createGain();
  gain.gain.value = 2;
  const vad = new AudioWorkletNode(context, "vad-processor");
  session.vad = vad;
  const destination = context.createMediaStreamDestination();
  session.processed = destination.stream;
  session.processed.getAudioTracks().forEach((track) => { track.enabled = false; });

  mic.connect(highPass);
  highPass.connect(lowPass);
  lowPass.connect(gain);
  gain.connect(vad);
  vad.connect(destination);
  vad.port.onmessage = ({ data }) => {
    if (student === session) onVolumeChange?.("me", data);
  };
}

function checkSession(session) {
  if (student !== session) throw new DOMException("Audio setup cancelled", "AbortError");
}

function connected(pc) {
  // Older browsers may only expose ICE state. A working ICE path alone
  // doesn't imply encrypted media is ready on browsers with both states.
  if (["failed", "disconnected", "closed"].includes(pc.iceConnectionState)) return false;
  return pc.connectionState
    ? pc.connectionState === "connected"
    : ["connected", "completed"].includes(pc.iceConnectionState);
}

function waitForTransport(peer, session, onFailure) {
  const { pc } = peer;
  const raw = session.raw.getAudioTracks()[0];
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(fail, 15000);

    function fail() {
      if (student !== session || !isCurrent(peer)) return;
      const failure = new DOMException("Audio connection unavailable", "NetworkError");
      if (!peer.connected) {
        reject(failure);
        return;
      }
      // A failed or interrupted hold must never come back live by itself.
      closeAllConnections();
      onFailure?.(failure);
    }

    function check() {
      if (student !== session || !isCurrent(peer)) return;
      if (connected(pc)) {
        clearTimeout(deadline);
        raw?.removeEventListener?.("ended", fail);
        peer.connected = true;
        resolve();
      } else if (peer.connected || [pc.connectionState, pc.iceConnectionState]
        .some((state) => ["failed", "closed", "disconnected"].includes(state))) {
        fail();
      }
    }

    peer.stopWatching = () => {
      clearTimeout(deadline);
      raw?.removeEventListener?.("ended", fail);
      pc.onconnectionstatechange = pc.oniceconnectionstatechange = null;
      if (!peer.connected) reject(new DOMException("Audio setup cancelled", "AbortError"));
    };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = check;
    raw?.addEventListener?.("ended", fail);
    if (!raw || raw.readyState === "ended") fail();
    else check();
  });
}

// The returned raw stream lets the UI observe device removal. This service
// owns both streams. Only the initially muted, filtered track reaches WebRTC.
export const initStudentConnection = async (_uid, { onNegotiating, onFailure } = {}) => {
  closeAllConnections();
  const session = {};
  student = session;
  try {
    session.context = newContext();
    // Unsupported contexts can throw synchronously here. Check before asking
    // for a device so a failed setup never leaves an unobserved mic request.
    await Promise.all([
      session.context.audioWorklet.addModule("/vad-processor.js"),
      acquireMic(session),
    ]);
    checkSession(session);
    buildAudioGraph(session);
    const peer = openPeer(HOST);
    const { pc } = peer;
    session.processed.getTracks().forEach((track) => pc.addTrack(track, session.processed));
    const offer = await pc.createOffer();
    checkSession(session);
    await pc.setLocalDescription(offer);
    checkSession(session);
    if (sendSocketMessage("webrtc-offer", offer) === false) {
      throw new Error("The classroom connection closed during audio setup.");
    }
    onNegotiating?.();
    checkSession(session);
    await waitForTransport(peer, session, onFailure);
    checkSession(session);
    return session.raw;
  } catch (error) {
    checkSession(session);
    closeAllConnections();
    throw error;
  }
};

export const setMicState = (active) => {
  if (!student?.processed) return false;
  const peer = peers.get(HOST);
  const tracks = student.processed.getAudioTracks();
  const available = peer?.connected === true && connected(peer.pc)
    && student.raw.getAudioTracks().some((track) => track.readyState !== "ended")
    && tracks.some((track) => track.readyState !== "ended");
  const enabled = available && Boolean(active);
  student.raw.getAudioTracks().forEach((track) => { track.enabled = enabled; });
  tracks.forEach((track) => { track.enabled = enabled; });
  if (active && available) resumeContext(student.context);
  return available;
};

function openPeer(uid) {
  const pc = createPeer(rtcConfig);
  const peer = { uid, pc, ready: false };
  peers.set(uid, peer);
  pc.onicecandidate = ({ candidate }) => {
    if (candidate && isCurrent(peer)) {
      sendSocketMessage("webrtc-ice-candidate", { candidate, targetUid: hostMode ? uid : null });
    }
  };

  if (hostMode) {
    pc.ontrack = ({ streams }) => {
      if (!isCurrent(peer) || !streams[0]) return;
      clearMeter(peer);
      peer.meterUnavailable = false;
      peer.stream = streams[0];
      onStreamAdded?.(uid, peer.stream);
      if (isCurrent(peer)) monitorAudioLevel();
    };
  }
  if (statsInterval === null) statsInterval = setInterval(reportStats, 2000);
  return peer;
}

function clearMeter(peer) {
  peer.meter?.source.disconnect();
  peer.meter?.analyser.disconnect();
  peer.meter = null;
}

function sampleMeter(peer) {
  if (peer.meterUnavailable) return;
  try {
    if (!peer.meter) {
      const ctx = getAudioContext();
      resumeContext(ctx);
      const source = ctx.createMediaStreamSource(peer.stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      peer.meter = { source, analyser, bins: new Uint8Array(analyser.frequencyBinCount) };
    }
    const { analyser, bins } = peer.meter;
    analyser.getByteFrequencyData(bins);
    let sum = 0;
    for (const level of bins) sum += level;
    onVolumeChange?.(peer.uid, 2 * sum / bins.length);
  } catch {
    // A blocked visualizer must not interrupt the remote audio element.
    clearMeter(peer);
    peer.meterUnavailable = true;
    console.warn("Audio level meter unavailable.");
  }
}

function monitorAudioLevel() {
  if (meterLoop || typeof requestAnimationFrame !== "function") return;
  const loop = {};
  meterLoop = loop;
  const sample = () => {
    if (meterLoop !== loop) return;
    loop.frame = requestAnimationFrame(sample);
    const speaker = getSpeaker?.();
    for (const peer of peers.values()) {
      if (!peer.stream) continue;
      if (!getSpeaker || speaker === peer.uid) sampleMeter(peer);
      else if (peer.meter) clearMeter(peer);
    }
  };
  sample();
}

function statsPeer() {
  if (hostMode && getSpeaker) return peers.get(getSpeaker());
  return [...peers.values()].find(({ pc }) => connected(pc));
}

async function reportStats() {
  const peer = statsPeer();
  if (!peer || !connected(peer.pc) || peer.sampling) return;
  peer.sampling = true;
  try {
    const reports = await peer.pc.getStats();
    if (!isCurrent(peer) || !connected(peer.pc) || statsPeer() !== peer) return;
    const sample = {};
    const candidates = [];
    let selectedId;
    reports.forEach((report) => {
      if (report.type === "transport" && report.selectedCandidatePairId) {
        selectedId = report.selectedCandidatePairId;
      }
      if (report.type === "candidate-pair" && report.state === "succeeded") {
        candidates.push(report);
      }
      if (["inbound-rtp", "remote-inbound-rtp"].includes(report.type) && report.kind === "audio") {
        const jitter = report.jitter;
        if (Number.isFinite(jitter) && jitter >= 0 && Number.isFinite(jitter * 1000)) sample.jitter = jitter * 1000;
      }
    });
    // Several paths can succeed. Don't attribute latency from an unused one.
    const pair = selectedId
      ? candidates.find((entry) => entry.id === selectedId)
      : candidates.find((entry) => entry.selected)
        ?? candidates.find((entry) => entry.nominated)
        ?? (candidates.length === 1 ? candidates[0] : null);
    const rtt = pair?.currentRoundTripTime;
    if (Number.isFinite(rtt) && rtt >= 0 && Number.isFinite(rtt * 1000)) sample.rtt = rtt * 1000;
    if (Object.keys(sample).length) sendSocketMessage("webrtc-stats", sample);
  } catch {
    // Some browsers stop reporting while a transport is closing.
  } finally {
    peer.sampling = false;
  }
}

async function applyDescription(peer, description) {
  await peer.pc.setRemoteDescription(description);
  if (!isCurrent(peer)) return;
  // Candidates may arrive before the offer, before the answer, or during
  // setRemoteDescription. Preserve their order until the queue is empty.
  const queued = iceQueues.get(peer.uid) || [];
  for (const candidate of queued) {
    await peer.pc.addIceCandidate(candidate);
    if (!isCurrent(peer)) return;
  }
  iceQueues.delete(peer.uid);
  peer.ready = true;
}

export const handleWebRTCSignal = async (type, payload, fromUid) => {
  if (!hostMode && !student) return;
  const uid = hostMode ? fromUid : HOST;
  if (!uid || !payload) return;

  const offer = hostMode && type === "webrtc-offer";
  if (offer && peers.has(uid)) removePeer(uid);
  const peer = offer ? openPeer(uid) : peers.get(uid);
  try {
    if (type === "webrtc-ice-candidate") {
      if (peer?.ready) {
        await peer.pc.addIceCandidate(payload);
      } else {
        if (!iceQueues.has(uid)) iceQueues.set(uid, []);
        iceQueues.get(uid).push(payload);
      }
    } else if (offer) {
      await applyDescription(peer, payload);
      if (!isCurrent(peer)) return;
      const answer = await peer.pc.createAnswer();
      if (!isCurrent(peer)) return;
      await peer.pc.setLocalDescription(answer);
      if (isCurrent(peer)) sendSocketMessage("webrtc-answer", { sdp: answer, targetUid: uid });
    } else if (!hostMode && peer && type === "webrtc-answer") {
      await applyDescription(peer, payload);
    }
  } catch (error) {
    // A replaced or departed peer can reject work that was already in flight.
    if (peer && !isCurrent(peer)) return;
    if (offer) removePeer(uid);
    throw error;
  }
};
