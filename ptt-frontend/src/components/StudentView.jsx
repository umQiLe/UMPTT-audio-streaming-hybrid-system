import { useEffect, useRef, useState } from "react";
import { Ban, Hand, Hourglass, Loader, Mic, MicOff, Pause, RefreshCw, XCircle } from "lucide-react";
import Header from "./Header";
import SpeakingIndicator from "./ui/SpeakingIndicator";
import Mascot from "./Mascot";
import { createStudentSession, initialSession } from "./studentSession";
import { readPreference, savePreference } from "../lib/preferences";

const screens = {
  connecting: { icon: Loader, title: "Connecting…", detail: "Joining the session." },
  waiting: { icon: Hourglass, title: "Waiting for the lecturer", detail: "You’ll join automatically when the session starts." },
  paused: { icon: Pause, title: "Session paused", detail: "Your microphone is off. You can request another turn when the lecturer resumes." },
  disconnected: { icon: RefreshCw, title: "Disconnected", action: "Reconnect" },
  blocked: { icon: Ban, title: "Access denied", action: "Try rejoining" },
};

function ConnectionScreen({ state, onRetry }) {
  const { icon: Icon, title, detail, action } = screens[state.phase];
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-12 text-center">
      <Icon aria-hidden="true" className={`size-10 text-muted-foreground ${state.phase === "connecting" ? "motion-safe:animate-spin" : ""}`} />
      <div role="status" aria-live="polite">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-2 max-w-sm text-muted-foreground">{state.notice || detail}</p>
      </div>
      {action && (
        <button type="button" onClick={onRetry}
          className="mt-3 rounded-full bg-primary px-6 py-3 font-semibold text-background focus-visible:ring-4 focus-visible:ring-ring">
          {action}
        </button>
      )}
    </main>
  );
}

function describeControl(state) {
  const { talking, hasFloor, audio, request, cooldown } = state;
  if (talking) return { label: "Release to Mute", icon: MicOff, hold: true, color: "bg-ptt-inuse text-white" };
  if (hasFloor && audio === "ready") {
    return { label: "Hold to Talk", icon: Mic, hold: true, color: "bg-ptt-active text-slate-950" };
  }
  if (cooldown) return { label: `Wait ${cooldown}s`, icon: Hourglass, disabled: true };
  if (audio === "starting") return { label: "Connecting microphone…", icon: Loader, disabled: true };
  if (audio === "negotiating") return { label: "Connecting audio…", icon: Loader, disabled: true };
  if (request === "cancelling") return { label: "Cancelling…", icon: Loader, disabled: true };
  if (request === "sending") return { label: "Sending…", icon: Loader, disabled: true };
  if (audio === "failed") return { label: "Retry microphone", icon: MicOff, color: "bg-destructive text-white" };
  if (hasFloor) return { label: "Enable microphone", icon: Mic };
  if (request === "queued") return { label: "Requested", icon: Hourglass, disabled: true };
  return { label: "Request to Speak", icon: Hand };
}

function describeSession(state) {
  if (state.talking) return "Your microphone is live. Release to mute.";
  if (state.audio === "starting") return "Allow microphone access if your browser asks.";
  if (state.audio === "negotiating") return "Connecting to the lecturer. Your microphone is muted.";
  if (state.audio === "failed") return state.notice || "Audio is unavailable. Please try again.";
  if (state.hasFloor) {
    return state.audio === "ready"
      ? "Hold the button, Space or Enter to talk. Release to mute."
      : "Enable your microphone, then hold to talk.";
  }
  if (state.request === "queued") return "Your lecturer has your request. You can cancel while you wait.";
  if (state.request === "sending") return "Sending your request to the lecturer.";
  if (state.request === "cancelling") return "Cancelling your request.";
  if (state.notice) return state.notice;
  return state.speaker
    ? `${state.speaker.name || "Another student"} has the floor. Request to join the queue.`
    : "The floor is open. Request a turn, then hold to talk.";
}

function TalkControl({ state, session }) {
  const { label, icon: Icon, hold, color, disabled } = describeControl(state);
  const queued = state.request === "queued" || state.request === "cancelling";
  const action = useRef(null);
  const restoreFocus = useRef(false);

  // A disabled request button can lose keyboard focus while the lecturer
  // decides. Restore it only if focus has not moved to another control.
  useEffect(() => {
    if (disabled || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) action.current?.focus({ preventScroll: true });
  }, [disabled, hold]);

  function request(event) {
    restoreFocus.current = event.detail === 0 && document.activeElement === event.currentTarget;
    session.current?.prepareOrRequest();
  }

  function startPointer(event) {
    if (event.button > 0 || event.isPrimary === false) return;
    const source = `pointer:${event.pointerId}`;
    if (!session.current?.press(source)) return;
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      session.current?.release(source);
    }
  }

  function endPointer(event) {
    session.current?.release(`pointer:${event.pointerId}`);
  }

  function handleKey(event) {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    const source = `key:${event.key}`;
    if (event.type === "keyup") session.current?.release(source);
    else if (!event.repeat) session.current?.press(source);
  }

  // Keep the hold control separate from the request button. A release after
  // losing the floor must never turn into a click on a new request.
  const controls = hold
    ? {
        onPointerDown: startPointer,
        onPointerUp: endPointer,
        onPointerCancel: endPointer,
        onLostPointerCapture: endPointer,
        onPointerLeave: (event) => {
          if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) endPointer(event);
        },
        onKeyDown: handleKey,
        onKeyUp: handleKey,
        onBlur: () => session.current?.release(),
        onContextMenu: (event) => event.preventDefault(),
        "aria-pressed": state.talking,
        "aria-keyshortcuts": "Space Enter",
      }
    : { onClick: request };

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-5 py-8 text-center">
      <h1 className="text-xl font-semibold">
        {state.hasFloor ? "You have the floor" : queued ? "In the queue" : "Live session"}
      </h1>
      <SpeakingIndicator isSpeaking={state.talking} audioLevel={state.level}>
        <button
          key={hold ? "hold" : "request"}
          ref={action}
          type="button"
          aria-describedby="student-status"
          disabled={disabled}
          className={`flex size-[min(16rem,72vw)] select-none flex-col items-center justify-center gap-3 rounded-full px-5 shadow-lg focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-primary motion-safe:transition-transform ${hold ? "touch-none" : "touch-manipulation"} ${disabled ? "cursor-wait bg-muted text-muted-foreground" : color || "bg-ptt-request text-slate-950"}`}
          {...controls}
        >
          <Icon aria-hidden="true" className={`size-14 ${Icon === Loader ? "motion-safe:animate-spin" : ""}`} />
          <span className="text-xl font-bold">{label}</span>
        </button>
      </SpeakingIndicator>
      <p id="student-status" role="status" aria-live="polite" aria-atomic="true"
        className="min-h-12 w-full max-w-sm break-words text-base text-muted-foreground">
        {describeSession(state)}
      </p>
      {state.hasFloor && (
        <button type="button" onClick={() => session.current?.yieldFloor()}
          className="flex min-h-11 items-center gap-2 rounded-full border border-destructive/50 bg-destructive/10 px-5 py-2 font-medium text-destructive hover:bg-destructive/20 focus-visible:ring-4 focus-visible:ring-ring">
          <XCircle aria-hidden="true" className="size-5" /> Release Floor
        </button>
      )}
      {queued && !state.hasFloor && (
        <button type="button" onClick={() => session.current?.cancel()} disabled={state.request === "cancelling"}
          className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-5 py-2 font-medium hover:bg-accent focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-60">
          <XCircle aria-hidden="true" className="size-5" /> Cancel Request
        </button>
      )}
    </main>
  );
}

export default function StudentView({ user, isDark, toggleTheme, role }) {
  const [state, setState] = useState(initialSession);
  const session = useRef(null);
  const [showMascot, setShowMascot] = useState(() => {
    // Defer the large animated images on a live classroom network.
    const saved = readPreference("showMascot");
    return saved === null ? import.meta.env.MODE !== "production" : saved === "true";
  });

  useEffect(() => {
    const client = createStudentSession(user, setState);
    session.current = client;
    return () => {
      session.current = null;
      client.dispose();
    };
  }, [user]);

  function toggleMascot() {
    setShowMascot(!showMascot);
    savePreference("showMascot", !showMascot);
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col font-sans">
      <Header user={user} isDark={isDark} toggleTheme={toggleTheme} role={role}
        showMascot={showMascot} toggleMascot={toggleMascot} />
      {state.phase === "active" ? (
        <>
          <TalkControl state={state} session={session} />
          {showMascot && <Mascot userHasFloor={state.hasFloor} userIsTalking={state.talking} />}
        </>
      ) : (
        <ConnectionScreen state={state} onRetry={() => session.current?.connect()} />
      )}
    </div>
  );
}
