import { useEffect, useRef, useState } from "react";
import { Outlet } from "react-router-dom";
import { Volume2 } from "lucide-react";
import { useLecturerSession } from "../hooks/useLecturerSession";

function SpeakerAudio({ stream, volume }) {
  const ref = useRef(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    ref.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const audio = ref.current;
    let current = true;
    audio.srcObject = stream;
    const interrupted = () => {
      if (current && audio.srcObject === stream) setBlocked(true);
    };
    audio.addEventListener("pause", interrupted);
    audio.addEventListener("error", interrupted);
    audio.play().then(
      () => { if (current) setBlocked(false); },
      () => { if (current) setBlocked(true); },
    );
    return () => {
      current = false;
      audio.removeEventListener("pause", interrupted);
      audio.removeEventListener("error", interrupted);
      audio.pause();
      audio.srcObject = null;
    };
  }, [stream]);

  async function resume() {
    const audio = ref.current;
    try {
      await audio.play();
      if (audio.srcObject === stream) setBlocked(false);
    } catch {
      if (audio.srcObject === stream) setBlocked(true);
    }
  }

  return (
    <>
      <audio ref={ref} muted={volume === 0} playsInline />
      {blocked && (
        <button
          type="button"
          className="fixed inset-x-4 top-16 z-50 mx-auto flex w-fit items-center gap-2 rounded-lg bg-primary px-5 py-3 font-medium text-background shadow-lg"
          onClick={resume}
        >
          <Volume2 size={18} /> Enable speaker audio
        </button>
      )}
    </>
  );
}

export default function LecturerLayout({ user }) {
  const session = useLecturerSession(user);
  const [volume, setVolume] = useState(1);
  const uid = session.speaker?.uid;
  const stream = uid && session.isActive && session.remoteStreams[uid];

  return (
    <>
      {stream && <SpeakerAudio key={uid} stream={stream} volume={volume} />}
      <Outlet context={{ ...session, user, volume, setVolume }} />
    </>
  );
}
