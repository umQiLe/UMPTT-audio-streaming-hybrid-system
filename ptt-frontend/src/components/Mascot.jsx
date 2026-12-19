import { memo, useCallback, useEffect, useRef, useState } from "react";
import blinkGif from "../assets/mascot_blink-ezgif-nobg.gif";
import talkGif from "../assets/mascot_talk-ezgif-nobg.gif";

const tips = {
  idle: ["Tap Request to Speak when you have a question.", "You can change the theme in your profile settings."],
  ready: ["Hold the button while you talk. Let go to mute.", "Finished? Release the floor for the next student."],
  live: ["Let go to mute. You’ll keep the floor until you release it."],
};

function Mascot({ userHasFloor, userIsTalking }) {
  const [tip, setTip] = useState(null);
  const [dock, setDock] = useState({ side: "right", y: null });
  const [position, setPosition] = useState(null);
  const drag = useRef(null);
  const nextTip = useRef(0);
  const hideTimer = useRef(null);
  const mode = userIsTalking ? "live" : userHasFloor ? "ready" : "idle";

  if (tip && tip.mode !== mode) setTip(null);
  const message = tip?.mode === mode && tip.text;

  const showTip = useCallback(() => {
    clearTimeout(hideTimer.current);
    const options = tips[mode];
    setTip({ mode, text: options[nextTip.current++ % options.length] });
    hideTimer.current = setTimeout(() => setTip(null), 4000);
  }, [mode]);

  useEffect(() => {
    const timer = setTimeout(showTip, mode === "live" ? 200 : mode === "ready" ? 5000 : 45000);
    return () => {
      clearTimeout(timer);
      clearTimeout(hideTimer.current);
    };
  }, [mode, showTip]);

  // On a phone the assistant gets its own row. A draggable overlay could
  // otherwise intercept a press or hide the release button.
  function startDrag(event) {
    if (event.button !== 0 || !event.isPrimary || window.innerWidth < 640) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
  }
  function move(event) {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 5) return;
    start.moved = true;
    setPosition({
      left: Math.max(0, Math.min(start.left + dx, document.documentElement.clientWidth - 80)),
      top: Math.max(0, Math.min(start.top + dy, window.innerHeight - 80)),
    });
  }
  function finish(event) {
    if (drag.current?.id !== event.pointerId) return;
    if (drag.current.moved && position) {
      setDock({ side: event.clientX < window.innerWidth / 2 ? "left" : "right", y: position.top });
    }
    drag.current = null;
    setPosition(null);
  }

  return (
    <div
      className="mx-4 mb-2 flex min-h-14 items-center justify-end gap-3 sm:fixed sm:z-30 sm:m-0 sm:touch-none sm:select-none"
      style={position || {
        [dock.side]: 16,
        top: dock.y === null ? "calc(100dvh - 10rem)" : `clamp(0px, ${dock.y}px, 100dvh - 80px)`,
      }}
    >
      <span role="status" aria-live="polite" className={message && !position
        ? `pointer-events-none rounded-xl border border-border bg-card p-2 text-sm shadow-sm sm:absolute sm:w-48 ${
          dock.side === "left" ? "sm:left-full sm:ml-2" : "sm:right-full sm:mr-2"
        }` : "sr-only"}>
          {message}
      </span>
      <button
        type="button"
        className="size-14 shrink-0 rounded-full sm:size-20 sm:cursor-grab sm:active:cursor-grabbing"
        aria-label="Assistant Mascot"
        onPointerDown={startDrag}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={showTip}
      >
        <img src={message || userIsTalking ? talkGif : blinkGif} alt="" draggable="false" className="size-full object-contain drop-shadow-md" />
      </button>
    </div>
  );
}

export default memo(Mascot);
