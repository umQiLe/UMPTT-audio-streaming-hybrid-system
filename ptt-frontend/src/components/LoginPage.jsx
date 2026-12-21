import { useState } from "react";
import { AudioLines, Mic, Radio, Users } from "lucide-react";
import { signInWithGoogle } from "../services/firebase";
import { signInMessage } from "../lib/classroomConfig";

export default function LoginPage() {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    if (waiting) return;
    setWaiting(true);
    setError("");
    try {
      await signInWithGoogle();
    } catch (reason) {
      setError(signInMessage(reason?.code));
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div className="grid min-h-full flex-1 place-items-center bg-[#eff3f4] p-4 text-[#142338] sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl bg-white shadow-xl shadow-slate-900/5 lg:min-h-[520px] lg:grid-cols-[.9fr_1.1fr]">
        <div className="relative flex flex-col justify-between overflow-hidden bg-[#12263b] p-7 text-white sm:p-10 lg:p-12">
          <div className="relative z-10 flex items-center gap-3 text-2xl font-bold tracking-tight">
            <span className="rounded-xl bg-[#c3f771] p-2 text-[#12263b]"><AudioLines aria-hidden strokeWidth={2.5} /></span>
            VoxGate <span className="border-l border-white/30 pl-3 text-xs font-semibold tracking-widest text-slate-300">UMPTT</span>
          </div>
          <svg aria-hidden className="absolute -right-10 top-0 h-full w-1/2 text-[#80b7b0]/25 lg:relative lg:inset-auto lg:my-8 lg:h-32 lg:w-full lg:text-[#a0d9ca]" viewBox="0 0 320 120" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round">
            <path d="M4 56v8m12-16v24m12-36v48m12-38v28m12-22v16m12-32v48m12-63v78m12-63v48m12-38v28m12-19v10m12-30v50m12-76v102m12-85v68m12-51v34m12-24v14m12-21v28m12-48v68m12-83v98m12-82v66m12-48v30m12-20v10m12-29v48m12-54v60m12-48v36m12-25v14m12-19v24m12-16v8" />
          </svg>
          <div className="hidden lg:block">
            <h1 className="text-4xl font-semibold tracking-tight">One mic at a time.</h1>
            <p className="mt-4 max-w-xs leading-relaxed text-slate-300">Request a turn, hold to speak and pass the floor to the next student.</p>
          </div>
        </div>
        <div className="flex flex-col justify-center p-7 sm:p-12 lg:p-14">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-teal-800"><Radio size={17} aria-hidden /> Classroom audio</p>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">Join the classroom</h2>
          <p className="mt-3 text-slate-600">Choose the Google account you use for class.</p>
          <div className="my-7 space-y-5 text-sm text-slate-600">
            <div className="flex gap-3">
              <Users className="mt-0.5 shrink-0 text-teal-800" size={19} aria-hidden />
              <p><strong className="block text-slate-900">Students</strong>Use your @siswa.um.edu.my or @siswa-old.um.edu.my account.</p>
            </div>
            <div className="flex gap-3">
              <Mic className="mt-0.5 shrink-0 text-teal-800" size={19} aria-hidden />
              <p><strong className="block text-slate-900">Lecturers</strong>Use the address added by your classroom host.</p>
            </div>
          </div>
          <button
            type="button"
            disabled={waiting}
            onClick={signIn}
            className="flex min-h-13 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold shadow-sm hover:bg-slate-50 focus-visible:outline-teal-700 disabled:opacity-70"
          >
            <svg aria-hidden width="20" height="20" viewBox="0 0 24 24">
              <path fill="#4285f4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.4c-.3 1.5-1.1 2.7-2.4 3.6v3h3.9c2.3-2.1 3.6-5.2 3.6-8.8Z"/>
              <path fill="#34a853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9L16 18.1c-1.1.7-2.4 1.1-4 1.1-3.1 0-5.8-2.1-6.7-5H1.2v3.1A12 12 0 0 0 12 24Z"/>
              <path fill="#fbbc05" d="M5.3 14.2a7 7 0 0 1 0-4.4V6.7H1.2a12 12 0 0 0 0 10.6Z"/>
              <path fill="#ea4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8l3.5-3.4A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.2 6.7l4.1 3.1c.9-2.9 3.6-5 6.7-5Z"/>
            </svg>
            <span>{waiting ? "Waiting for Google…" : "Sign in with Google"}</span>
          </button>
          {error && <p role="alert" className="mt-4 rounded-xl bg-orange-50 p-4 text-sm text-orange-950">{error}</p>}
        </div>
      </div>
    </div>
  );
}
