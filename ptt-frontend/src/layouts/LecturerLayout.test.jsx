// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import LecturerLayout from "./LecturerLayout";

const state = vi.hoisted(() => ({ room: null, outlet: null }));
vi.mock("../hooks/useLecturerSession", () => ({ useLecturerSession: () => state.room }));
vi.mock("react-router-dom", () => ({ Outlet: ({ context }) => { state.outlet = context; return null; } }));

describe("lecturer playback", () => {
  let play, pause;
  beforeEach(() => {
    state.room = { isActive: true, speaker: null, remoteStreams: { aya: {}, ben: {} } };
    play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });
  afterEach(cleanup);

  it("attaches only the active speaker and stops the prior stream on handoff or pause", () => {
    const view = render(<LecturerLayout />);
    const audio = () => view.container.querySelector("audio");
    expect(audio()).toBeNull();
    state.room.speaker = { uid: "aya" };
    view.rerender(<LecturerLayout />);
    const first = audio();
    expect(first.srcObject).toBe(state.room.remoteStreams.aya);
    state.room.speaker = { uid: "ben" };
    view.rerender(<LecturerLayout />);
    expect(first.srcObject).toBeNull();
    expect(audio().srcObject).toBe(state.room.remoteStreams.ben);
    expect(play).toHaveBeenCalledTimes(2);
    state.room.isActive = false;
    view.rerender(<LecturerLayout />);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(audio()).toBeNull();
  });

  it("exposes an action for blocked playback, later interruptions and mute", async () => {
    state.room.speaker = { uid: "aya" };
    play.mockRejectedValueOnce(new Error("Waiting for a gesture"));
    const view = render(<LecturerLayout />);
    const audio = view.container.querySelector("audio");
    fireEvent.click(await screen.findByRole("button", { name: "Enable speaker audio" }));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
    fireEvent.pause(audio);
    expect(screen.getByRole("button", { name: "Enable speaker audio" })).toBeTruthy();
    act(() => state.outlet.setVolume(0));
    expect(audio.muted).toBe(true);
    expect(audio.volume).toBe(0);
    act(() => state.outlet.setVolume(0.4));
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBe(0.4);
  });
});
