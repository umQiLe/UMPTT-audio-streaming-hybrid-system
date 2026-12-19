import { useState } from "react";
import { Mic, MicOff, Pause, Volume1, Volume2, VolumeX } from "lucide-react";
import UserAvatar from "./UserAvatar";
import SpeakingIndicator from "./ui/SpeakingIndicator";

export default function CurrentSpeakerCard({
  speaker, audioLevel, onForceRelease, volume, setVolume, paused,
}) {
  const [lastVolume, setLastVolume] = useState(1);
  const VolumeIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const EmptyIcon = paused ? Pause : Mic;
  const displayName = speaker?.name || speaker?.email?.split("@")[0] || "Student";

  function toggleMute() {
    if (volume) {
      setLastVolume(volume);
      setVolume(0);
    } else {
      setVolume(lastVolume);
    }
  }

  return (
    <section className="flex min-h-80 min-w-0 flex-col items-center rounded-2xl border border-border bg-card p-5 text-center shadow-sm">
      <h2 className="text-base font-semibold">Current speaker</h2>
      <div className="flex w-full flex-1 flex-col items-center justify-center py-6">
        {speaker ? (
          <>
            <SpeakingIndicator isSpeaking={audioLevel > 1} audioLevel={audioLevel}>
              <UserAvatar
                src={speaker.picture}
                name={displayName}
                className="size-24 rounded-full border-4 border-background bg-ptt-active text-4xl text-slate-950 shadow-sm"
              />
            </SpeakingIndicator>
            <h3 aria-live="polite" className="mt-4 max-w-full break-words text-2xl font-semibold">{displayName}</h3>
            {speaker.email && <p className="max-w-full break-all text-sm text-muted-foreground">{speaker.email}</p>}
            <div className="mt-4 h-2 w-full max-w-60 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-ptt-active transition-[width] duration-100" style={{ width: `${audioLevel}%` }} />
            </div>
            <button type="button" onClick={onForceRelease} className="mt-5 flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-medium text-background">
              <MicOff size={18} /> Release floor
            </button>
          </>
        ) : (
          <>
            <div className={`mb-5 rounded-full p-6 ${paused ? "bg-muted text-muted-foreground" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>
              <EmptyIcon size={42} strokeWidth={1.7} />
            </div>
            <h3 className="text-xl font-semibold">{paused ? "Session paused" : "No one is speaking"}</h3>
            <p className="mt-2 max-w-64 text-sm leading-6 text-muted-foreground">
              {paused ? "Resume the session to accept requests." : "The first student to request an open floor gets the mic. Grant waiting requests from the list."}
            </p>
          </>
        )}
      </div>

      <div className="flex w-full max-w-72 items-center gap-2">
        <button type="button" onClick={toggleMute} className="rounded-full p-2 hover:bg-muted" aria-label={volume === 0 ? "Unmute speaker" : "Mute speaker"}>
          <VolumeIcon size={18} />
        </button>
        <input type="range" aria-label="Speaker volume" min="0" max="1" step="0.01" value={volume} onChange={(event) => setVolume(event.target.valueAsNumber)} className="h-5 min-w-0 flex-1 accent-primary" />
        <span className="w-11 text-right text-sm text-muted-foreground tabular-nums">{Math.round(volume * 100)}%</span>
      </div>
    </section>
  );
}
