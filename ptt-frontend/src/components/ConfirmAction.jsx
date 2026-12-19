import { useEffect, useId, useRef } from "react";

export default function ConfirmAction({ title, message, label, onClose, onConfirm }) {
  const ref = useRef(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={onClose}
      className="m-auto w-[min(24rem,90vw)] rounded-2xl border border-border bg-card p-6 text-card-foreground backdrop:bg-black/60"
    >
      <h2 id={heading} className="break-words text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg px-4 text-sm font-medium hover:bg-muted">
          Cancel
        </button>
        <button type="button" onClick={onConfirm} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-background">
          {label}
        </button>
      </div>
    </dialog>
  );
}
