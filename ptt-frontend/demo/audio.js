// Use the real processor and peer connection, with a generated input signal.
// Neither a microphone permission request nor a remote ICE server is needed.
export async function captureAudio() {
  const context = new AudioContext();
  const tone = context.createOscillator();
  const gain = context.createGain();
  const output = context.createMediaStreamDestination();
  tone.frequency.value = 330;
  gain.gain.value = 0.025;
  tone.connect(gain).connect(output);
  tone.start();
  const [track] = output.stream.getAudioTracks();
  const stop = track.stop.bind(track);
  track.stop = () => {
    if (track.readyState === "ended") return;
    stop();
    tone.stop();
    void context.close();
  };
  return output.stream;
}

export function createPeer() {
  return new RTCPeerConnection({ iceServers: [] });
}
