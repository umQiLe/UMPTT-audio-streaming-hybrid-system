import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { BrowserRouter, HashRouter } from "react-router-dom";
import { configureFirebase } from "./services/firebase";
import { loadClassroomConfig } from "./lib/classroomConfig";

const demo = import.meta.env.MODE === "classroom-demo";
const Router = demo ? HashRouter : BrowserRouter;
const root = createRoot(document.getElementById("root"));

async function start() {
  try {
    if (!demo) configureFirebase(await loadClassroomConfig());
    root.render(
      <StrictMode>
        <Router>
          <App />
        </Router>
      </StrictMode>,
    );
  } catch {
    root.render(
      <main role="alert" className="grid min-h-dvh place-items-center bg-slate-100 p-6 text-slate-900">
        <div className="max-w-md rounded-3xl bg-white p-8 shadow-sm">
          <p className="text-sm font-semibold text-teal-800">VoxGate · UMPTT</p>
          <h1 className="mt-4 text-2xl font-semibold">Classroom unavailable</h1>
          <p className="mt-3 text-slate-600">
            Reopen the link shared by your lecturer. Hosts can check the web settings and start the server from the local setup page.
          </p>
          <button type="button" onClick={() => window.location.reload()} className="mt-6 rounded-xl bg-teal-800 px-6 py-3 font-semibold text-white">Try again</button>
        </div>
      </main>,
    );
  }
}

start();
