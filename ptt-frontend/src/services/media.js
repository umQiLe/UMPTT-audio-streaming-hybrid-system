// Keep the native browser boundary separate so offline tests need no device or network.
export const captureAudio = (constraints) => navigator.mediaDevices.getUserMedia(constraints);
export const createPeer = (config) => new RTCPeerConnection(config);
