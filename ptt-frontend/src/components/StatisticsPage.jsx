import React from "react";
import { FileDown, AlertTriangle } from "lucide-react";
import ChartAreaInteractive from "./AreaChart";
import { ChartRadialText } from "./RadialChart";
import { ChartLineInteractive as LineChart } from "./LineChart";
import AudioLatencyChart from "./AudioLatencyChart";

import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import { classroomMetrics } from "../lib/classroomMetrics";
import { classroomRequest } from "../services/classroomApi";

function useStatistics(user, connected) {
  const [result, setResult] = React.useState({});
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      let delay = 5000;
      try {
        const response = await classroomRequest(user, "session/current/stats", controller.signal);
        if (controller.signal.aborted) return;
        if (response.status === 404) {
          setResult({ error: "Waiting for the classroom to start." });
        } else if (response.status === 401 || response.status === 403) {
          setResult({ error: "Sign in as the lecturer who started this session." });
          delay = 30000;
        } else if (!response.ok) {
          throw new Error();
        } else {
          const stats = await response.json();
          if (!controller.signal.aborted) setResult({ stats });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ error: "Could not refresh statistics. Check your connection." });
        delay = 10000;
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, delay);
    }
    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [user, connected, attempt]);

  return { ...result, retry: () => setAttempt((n) => n + 1) };
}

const StatisticsPage = () => {
  const room = useOutletContext();
  // Drop data, retries and any in-flight report when we leave this classroom.
  const sessionKey = room.isConnected ? room.sessionStartTime : "disconnected";
  return <SessionStatistics key={sessionKey} room={room} />;
};

function SessionStatistics({ room }) {
  const { user, isConnected, status, reconnect } = room;
  const { stats, error, retry } = useStatistics(user, isConnected);
  const [activeTab, setActiveTab] = React.useState("session");
  const [downloading, setDownloading] = React.useState(false);
  const report = React.useRef(null);
  React.useEffect(() => () => report.current?.abort(), []);
  const { lineData, areaData, audioData, latestMetrics } = React.useMemo(
    () => classroomMetrics(stats), [stats],
  );

  async function downloadReport() {
    if (report.current) return;
    const controller = new AbortController();
    report.current = controller;
    setDownloading(true);
    try {
      const id = encodeURIComponent(stats.sessionId);
      const res = await classroomRequest(user, `session/${id}/report`, controller.signal);
      if (!res.ok || !res.headers.get("content-type")?.includes("application/pdf")) throw new Error();
      const file = await res.blob();
      if (controller.signal.aborted) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = `UMPTT-${id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      if (!controller.signal.aborted) toast.error("Could not download the report. Check that the session is still open.");
    } finally {
      report.current = null;
      if (!controller.signal.aborted) setDownloading(false);
    }
  }

  if (status === "offline" || error) {
    return (
      <div role="alert" className="m-auto flex flex-col items-center gap-4 p-8 text-center">
        <AlertTriangle size={32} className="text-amber-600" />
        <h1 className="text-xl font-semibold">{status === "offline" ? "The classroom is disconnected." : error}</h1>
        <button type="button" onClick={status === "offline" ? reconnect : retry} className="rounded-lg bg-primary px-5 py-3 text-background">
          {status === "offline" ? "Reconnect" : "Retry now"}
        </button>
      </div>
    );
  }

  if (!stats || !isConnected) return <p role="status" className="m-auto p-8">Loading statistics…</p>;

  return (
    <div className="mx-auto min-w-0 w-full max-w-screen-2xl px-4 py-6 sm:px-6 space-y-6 bg-background text-foreground">
      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Analytics Dashboard
            </h1>
            {stats && stats.sessionId && (
              <button
                onClick={downloadReport}
                disabled={downloading}
                aria-label="Download PDF report"
                className="inline-flex items-center justify-center rounded-full size-11 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                title="Download PDF Report"
              >
                <FileDown className="w-5 h-5" />
              </button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Real-time insights for Session {stats.sessionId?.substring(0, 8)}
          </p>
        </div>

        <div className="flex bg-muted rounded-lg p-1">
          <button
            aria-pressed={activeTab === "session"}
            onClick={() => setActiveTab("session")}
            className={`px-4 py-2 text-sm font-medium rounded-md ${
              activeTab === "session"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Session Metrics
          </button>
          <button
            aria-pressed={activeTab === "system"}
            onClick={() => setActiveTab("system")}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${
              activeTab === "system"
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            System Health
          </button>
        </div>
      </div>

      {/* --- SESSION TAB --- */}
      {activeTab === "session" && (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
          {/* KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Students who spoke"
              value={stats.activeUsers}
              sub={`of ${stats.totalUsers} joined`}
              color="blue"
              progress={
                stats.totalUsers > 0
                  ? (stats.activeUsers / stats.totalUsers) * 100
                  : 0
              }
            />
            <StatCard
              title="Participation"
              value={`${stats.participationRate}%`}
              sub="Share of attendees"
              color="green"
              progress={Number(stats.participationRate)}
            />
            <StatCard
              title="Avg Duration"
              value={`${stats.avgSpeakingDuration}s`}
              sub="Average turn length"
              color="purple"
            />
            <StatCard
              title="Queue Drop-off"
              value={`${stats.dropOffRate}%`}
              sub="Requests without a grant"
              color="orange"
              progress={Number(stats.dropOffRate)}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Participation Chart */}
            <div className="lg:col-span-1 min-w-0">
              <ChartRadialText
                totalUsers={stats.totalUsers}
                activeUsers={stats.activeUsers}
              />
            </div>

            {/* Request Line Chart */}
            <div className="lg:col-span-2 min-w-0">
              <LineChart data={lineData} />
            </div>
          </div>

          {/* Detailed Student Table */}
          <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden">
            <div className="p-4 border-b border-border">
              <h3 className="text-lg font-semibold">Student Performance</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-muted/50 text-muted-foreground font-medium border-b border-border">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3 text-right">Speaks</th>
                    <th className="px-4 py-3 text-right">Total Time</th>
                    <th className="px-4 py-3 text-right">Avg Turn</th>
                    <th
                      className="px-4 py-3 text-right"
                      title="Score = (Speaks × 5) + Duration"
                    >
                      Score (?)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {stats.studentPerformance &&
                  stats.studentPerformance.length > 0 ? (
                    stats.studentPerformance.map((s) => (
                      <tr
                        key={s.uid}
                        className="hover:bg-muted/30 transition-colors"
                      >
                        <td className="px-4 py-3 font-medium">
                          <div>{s.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {s.email}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">{s.speakCount}</td>
                        <td className="px-4 py-3 text-right">
                          {s.totalDuration}s
                        </td>
                        <td className="px-4 py-3 text-right">
                          {s.avgDuration}s
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-primary">
                          {s.engagementScore}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={5}
                        className="p-8 text-center text-muted-foreground"
                      >
                        No data available yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === "system" && (
        <section className="space-y-5">
          <p className="text-sm text-muted-foreground">Each reading uses its latest minute with data. A dash means no measurement yet.</p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              ["Network round trip", latestMetrics.latency],
              ["Audio round trip", latestMetrics.audioLatency],
              ["Max jitter", latestMetrics.jitter],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border bg-card p-5 shadow-sm">
                <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
                <p className="mt-2 text-3xl font-semibold tabular-nums">
                  {value === null ? "—" : <>{value} <span className="text-base text-muted-foreground">ms</span></>}
                </p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {areaData.length ? <div className="min-w-0"><ChartAreaInteractive data={areaData} /></div> : <p>Waiting for network samples.</p>}
            {audioData.length ? <div className="min-w-0"><AudioLatencyChart data={audioData} /></div> : <p>Audio samples appear after a student connects their microphone.</p>}
          </div>
        </section>
      )}
    </div>
  );
}

// Simple reusable card component
const StatCard = ({ title, value, sub, color = "blue", progress }) => {
  const gradients = {
    blue: "from-blue-500/10",
    green: "from-emerald-500/10",
    purple: "from-purple-500/10",
    orange: "from-orange-500/10",
    red: "from-red-500/10",
  };
  const bars = {
    blue: "bg-blue-500",
    green: "bg-emerald-500",
    purple: "bg-purple-500",
    orange: "bg-orange-500",
    red: "bg-red-500",
  };

  return (
    <div className="bg-card p-4 sm:p-6 rounded-xl border border-border shadow-sm relative overflow-hidden">
      <div
        className={`absolute top-0 right-0 w-24 h-24 bg-gradient-to-br ${gradients[color] || gradients.blue} to-transparent rounded-bl-full`}
      />
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <div className="mt-2 flex flex-col gap-1">
        <span className="text-2xl sm:text-4xl font-bold text-foreground">{value}</span>
        {sub && <span className="text-sm text-muted-foreground">{sub}</span>}
      </div>
      {typeof progress === "number" && (
        <div className="mt-3 h-1 w-full bg-muted rounded-full overflow-hidden">
          <div
            className={`h-full ${bars[color] || bars.blue}`}
            style={{ width: `${Math.min(Math.max(progress, 0), 100)}%` }}
          />
        </div>
      )}
    </div>
  );
};

export default StatisticsPage;
