import { lazy, Suspense, useState, useEffect } from "react";
import { Navigate, Routes, Route } from "react-router-dom";
import { auth, logout } from "./services/firebase";
import { onAuthStateChanged } from "firebase/auth";
import LoginPage from "./components/LoginPage";
import Header from "./components/Header";
import Footer from "./components/Footer";
import { Toaster } from "sonner";

import Logo from "./assets/UMPTT Logo";

import { checkClassroomRole } from "./lib/classroomRole";
import { readPreference, savePreference } from "./lib/preferences";

const StudentView = lazy(() => import("./components/StudentView"));
const LecturerLayout = lazy(() => import("./layouts/LecturerLayout"));
const LecturerView = lazy(() => import("./components/LecturerView"));
const StatisticsPage = lazy(() => import("./components/StatisticsPage"));

function App() {
  const [{ user, role, loading }, setAccount] = useState({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const [isDark, setIsDark] = useState(() => {
    const savedTheme = readPreference("theme");
    if (savedTheme) {
      return savedTheme === "dark";
    }
    return (
      window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
    );
  });

  const toggleTheme = () => {
    savePreference("theme", isDark ? "light" : "dark");
    setIsDark(!isDark);
  };

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [isDark]);

  useEffect(() => {
    let pending;
    const unavailable = () => setAccount({ role: "unavailable" });
    const timer = setTimeout(unavailable, 15000);
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      clearTimeout(timer);
      pending?.abort();
      setSignOutFailed(false);
      if (!currentUser) {
        setAccount({ user: null });
        return;
      }
      const controller = new AbortController();
      pending = controller;
      setAccount({ loading: true });
      try {
        const confirmed = await checkClassroomRole(currentUser, controller.signal);
        if (!controller.signal.aborted) setAccount({ user: currentUser, role: confirmed });
      } catch {
        if (!controller.signal.aborted) unavailable();
      }
    }, () => {
      clearTimeout(timer);
      pending?.abort();
      unavailable();
    });
    return () => {
      clearTimeout(timer);
      pending?.abort();
      unsubscribe();
    };
  }, [attempt]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen bg-background">
        <Logo className="w-24 h-24 text-primary animate-pulse" />
        <p className="mt-4 text-lg font-medium text-muted-foreground animate-pulse">
          Checking classroom access…
        </p>
      </div>
    );
  }

  if (role === "unauthorized" || role === "unavailable") {
    const denied = role === "unauthorized";
    return (
      <main className="grid min-h-dvh place-items-center bg-background p-5">
        <div role="alert" className="max-w-md rounded-2xl border border-border bg-card p-7">
          <h1 className="text-2xl font-semibold">{denied ? "This account can’t join" : "Couldn’t confirm access"}</h1>
          <p className="mt-3 text-muted-foreground">
            {denied ? "Choose a verified student account or ask the host to add your lecturer email in setup."
              : "Check your internet connection. The host can confirm the Firebase project and Google sign-in settings."}
          </p>
          {signOutFailed && <p className="mt-3">Couldn’t sign out. Check your connection and try again.</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" className="rounded-lg bg-primary px-4 py-3 font-medium text-background"
              onClick={() => { setAccount({ loading: true }); setAttempt(value => value + 1); }}>Try again</button>
            <button type="button" className="rounded-lg border border-border px-4 py-3 font-medium"
              onClick={() => Promise.resolve().then(logout).catch(() => setSignOutFailed(true))}>Sign out</button>
          </div>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <div className="flex flex-col min-h-dvh items-stretch">
        <main className="flex flex-grow">
          <LoginPage />
        </main>

        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-dvh">
      <Toaster />
      <Suspense fallback={<p role="status" className="m-auto p-8">Opening classroom…</p>}>
      {role === "student" ? (
        <StudentView
          key={user.uid}
          user={user}
          isDark={isDark}
          toggleTheme={toggleTheme}
          role={role}
        />
      ) : (
        <>
          <Header
            user={user}
            isDark={isDark}
            toggleTheme={toggleTheme}
            role={role}
          />
          <main className="flex flex-grow min-w-0">
            <Routes>
              <Route element={<LecturerLayout key={user.uid} user={user} />}>
                <Route path="/" element={<LecturerView />} />
                <Route path="/statistics" element={<StatisticsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </main>
        </>
      )}
      </Suspense>
      <Footer />
    </div>
  );
}

export default App;
