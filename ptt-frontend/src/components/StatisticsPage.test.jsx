// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import StatisticsPage from "./StatisticsPage";

const mock = vi.hoisted(() => ({ room: null, request: vi.fn() }));
vi.mock("../services/classroomApi", () => ({ classroomRequest: mock.request }));
vi.mock("react-router-dom", () => ({ useOutletContext: () => mock.room }));
vi.mock("./LineChart", () => ({ ChartLineInteractive: () => null }));
vi.mock("./RadialChart", () => ({ ChartRadialText: () => null }));
vi.mock("./AreaChart", () => ({ default: () => null }));
vi.mock("./AudioLatencyChart", () => ({ default: () => null }));

const response = {
  ok: true, status: 200,
  json: async () => ({
    sessionId: "first-class", activeUsers: 1, totalUsers: 1, dropOffRate: "0.0",
    participationRate: "100.0", avgSpeakingDuration: "2.5",
    studentPerformance: [{ uid: "aya", name: "Aya", speakCount: 1 }],
  }),
};
const pending = () => new Promise(() => {});

describe("session statistics lifecycle", () => {
  beforeEach(() => {
    mock.room = { user: { uid: "demo" }, isConnected: true, sessionStartTime: 10, status: "live" };
    mock.request.mockReset();
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("retries a missing session and hides the old roster while reconnecting", async () => {
    mock.request.mockResolvedValueOnce({ status: 404 }).mockResolvedValueOnce(response).mockImplementation(pending);
    const view = render(<StatisticsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry now" }));
    expect(await screen.findByText("Aya")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download PDF report" }));
    const [user, path, signal] = mock.request.mock.calls[2];
    expect([user, path]).toEqual([mock.room.user, "session/first-class/report"]);
    mock.room = { ...mock.room, isConnected: false, status: "offline", sessionStartTime: null };
    view.rerender(<StatisticsPage />);
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole("alert")).toBeTruthy();
    mock.room = { ...mock.room, isConnected: true, status: "live", sessionStartTime: 30 };
    view.rerender(<StatisticsPage />);
    expect(screen.queryByText("Aya")).toBeNull();
    expect(screen.queryByRole("button", { name: "Download PDF report" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("does not overlap refreshes and cancels the outstanding call on navigation", async () => {
    vi.useFakeTimers();
    mock.request.mockResolvedValueOnce(response).mockImplementation(pending);
    const view = render(<StatisticsPage />);
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(mock.request).toHaveBeenCalledTimes(2);
    const signal = mock.request.mock.calls[1][2];
    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(mock.request).toHaveBeenCalledTimes(2);
  });

  it("gives useful feedback for an account that cannot view this class", async () => {
    mock.request.mockResolvedValueOnce({ status: 403 });
    render(<StatisticsPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Sign in as the lecturer");
  });
});
