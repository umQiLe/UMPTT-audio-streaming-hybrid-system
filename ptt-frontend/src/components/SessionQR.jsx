import { useEffect, useRef, useState } from "react";
import { Check, Copy, Maximize2, Wifi, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { classroomRequest } from "../services/classroomApi";

export default function SessionQR({ lanIP, user }) {
  const dialog = useRef(null);
  const [wifi, setWifi] = useState("Loading…");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    classroomRequest(user, "system/info", controller.signal)
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then((data) => setWifi(data.ssid || "Unavailable"))
      .catch(() => { if (!controller.signal.aborted) setWifi("Unavailable"); });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const url = new URL("/", window.location.origin);
  if (lanIP) url.hostname = lanIP;
  const joinUrl = url.origin;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
    } catch {
      toast.error("Copy unavailable. Select the classroom link below the code.");
    }
  }

  return (
    <section className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-5 text-center shadow-sm">
      <h2 className="text-base font-semibold">Join the classroom</h2>
      <button
        type="button"
        className="group relative my-3 cursor-zoom-in rounded-xl border border-neutral-200 bg-white"
        aria-label="Enlarge classroom QR code"
        onClick={() => dialog.current.showModal()}
      >
        <QRCodeSVG value={joinUrl} size={176} marginSize={4} className="max-w-full rounded-xl" />
        <Maximize2 aria-hidden size={16} className="absolute right-1 bottom-1 rounded-sm bg-white text-black opacity-60 group-hover:opacity-100" />
      </button>
      <p className="flex max-w-full items-center gap-1.5 text-sm text-muted-foreground">
        <Wifi size={16} className="shrink-0" aria-hidden />
        <span className="break-all">{wifi}</span>
      </p>
      <p className="my-2 max-w-full select-all break-all text-sm">{joinUrl}</p>
      <button type="button" onClick={copyLink} className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-accent">
        {copied ? <Check size={16} /> : <Copy size={16} />}
        <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
      </button>
      <dialog ref={dialog} aria-label="Join the classroom" className="m-auto rounded-2xl bg-white p-3 text-neutral-950 backdrop:bg-black/75">
        <div className="flex items-center justify-between gap-4 px-2">
          <h2 className="font-semibold">Scan to join</h2>
          <button type="button" aria-label="Close QR code" className="rounded-lg p-2 hover:bg-neutral-100" onClick={() => dialog.current.close()}>
            <X />
          </button>
        </div>
        <QRCodeSVG value={joinUrl} size={640} marginSize={4} className="h-auto w-[min(80vw,70dvh)]" />
        <p className="mb-2 break-all">{joinUrl}</p>
      </dialog>
    </section>
  );
}
