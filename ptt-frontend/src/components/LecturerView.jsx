import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Clock, Pause, Play, RefreshCw } from "lucide-react";
import CurrentSpeakerCard from "./CurrentSpeakerCard";
import ParticipantList from "./ParticipantList";
import SessionQR from "./SessionQR";
import ConfirmAction from "./ConfirmAction";

function SessionTimer({ startedAt }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
      <Clock size={15} aria-hidden /> {parts.map((n) => String(n).padStart(2, "0")).join(":")}
    </span>
  );
}

export default function LecturerView() {
  const room = useOutletContext();
  const [mode, setMode] = useState("active");
  const [confirmPause, setConfirmPause] = useState(false);
  if (confirmPause && !room.isActive) setConfirmPause(false);
  const tabs = {
    active: { name: "Active", items: room.participants, action: room.handleKick },
    requests: { name: "Requests", items: room.requestQueue, action: room.handleRemoveRequest },
    banned: { name: "Banned", items: room.bannedList, action: room.handleUnban },
  };
  const current = tabs[mode];

  return (
    <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Lecturer control panel</h1>
          <span role="status" className={`flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ${
            room.isActive ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "bg-muted text-foreground"
          }`}>
            <span className="size-2 rounded-full bg-current" />
            {{ live: "Live", paused: "Paused", connecting: "Connecting…", offline: "Disconnected" }[room.status]}
          </span>
          {room.sessionStartTime && <SessionTimer startedAt={room.sessionStartTime} />}
        </div>
        {room.isConnected && (
          <button
            type="button"
            onClick={() => room.isActive ? setConfirmPause(true) : room.handleToggle()}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium shadow-sm hover:bg-muted"
          >
            {room.isActive ? <Pause size={16} /> : <Play size={16} />}
            {room.isActive ? "Pause session" : "Resume session"}
          </button>
        )}
      </div>

      {room.error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
          <p>{room.error}</p>
          <button type="button" onClick={room.reconnect} className="flex items-center gap-2 rounded-lg bg-primary px-4 py-3 text-background">
            <RefreshCw size={16} /> Reconnect
          </button>
        </div>
      )}

      {room.isConnected && (
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,0.7fr)_minmax(0,1.3fr)] lg:gap-5">
          <CurrentSpeakerCard
            speaker={room.speaker}
            audioLevel={room.audioLevel}
            onForceRelease={room.handleForceRelease}
            volume={room.volume}
            setVolume={room.setVolume}
            paused={!room.isActive}
          />
          <section aria-label="Classroom participants" className="flex min-w-0 flex-col rounded-2xl border border-border bg-card p-4 shadow-sm md:row-span-2 lg:order-last lg:row-span-1 lg:max-h-[max(28rem,calc(100dvh-16rem))]">
            <div className="mb-4 flex border-b border-border" role="group" aria-label="Participant lists">
              {Object.entries(tabs).map(([key, tab]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={mode === key}
                  onClick={() => setMode(key)}
                  className={`min-h-11 flex-1 border-b-2 px-1 text-xs font-medium sm:text-sm ${
                    mode === key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.name} ({tab.items.length})
                </button>
              ))}
            </div>
            <ParticipantList key={mode} mode={mode} participants={current.items} speaker={room.speaker} onAction={current.action} onGrant={room.handleGrant} />
          </section>
          <SessionQR lanIP={room.lanIP} user={room.user} />
        </div>
      )}
      {confirmPause && room.isActive && (
        <ConfirmAction
          title="Pause the session?"
          message="The current microphone will mute and pending requests will clear. Students stay connected and can request again when you resume."
          label="Pause session"
          onClose={() => setConfirmPause(false)}
          onConfirm={() => {
            setConfirmPause(false);
            room.handleToggle();
          }}
        />
      )}
    </div>
  );
}
