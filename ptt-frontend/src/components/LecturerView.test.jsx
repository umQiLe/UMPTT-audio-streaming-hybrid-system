// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import LecturerView from "./LecturerView";

const context = vi.hoisted(() => ({ room: null }));
vi.mock("react-router-dom", () => ({ useOutletContext: () => context.room }));
vi.mock("./CurrentSpeakerCard", () => ({ default: () => null }));
vi.mock("./SessionQR", () => ({ default: () => null }));

const aya = { uid: "aya", name: "Aya Tan", email: "aya@siswa.um.edu.my" };
const ben = { uid: "ben", name: "Ben Lim", email: "ben@siswa-old.um.edu.my" };
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));

describe("lecturer moderation", () => {
  beforeEach(() => {
    context.room = {
      participants: [aya, ben], requestQueue: [aya, ben], bannedList: [],
      handleKick: vi.fn(), handleGrant: vi.fn(), handleRemoveRequest: vi.fn(),
      handleToggle: vi.fn(), reconnect: vi.fn(),
      isConnected: true, isActive: true, status: "live",
    };
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
  });
  afterEach(cleanup);

  it("keeps the original queue position when filtered and grants the selected UID", () => {
    render(<LecturerView />);
    click("Requests (2)");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  BEN " } });
    expect(screen.getByText("#2")).toBeTruthy();
    expect(screen.queryByText("Aya Tan")).toBeNull();
    click("Grant floor to Ben Lim");
    expect(context.room.handleGrant).toHaveBeenCalledWith("ben");
    click("Active (2)");
    expect(screen.getByRole("searchbox").value).toBe("");
    expect(screen.getByText("Aya Tan")).toBeTruthy();
  });

  it("forgets a confirmation when a request is withdrawn, even if the student requests again", () => {
    const { rerender } = render(<LecturerView />);
    click("Requests (2)");
    click("Remove Ben Lim");
    expect(screen.getByRole("dialog")).toBeTruthy();
    context.room.requestQueue = [aya];
    rerender(<LecturerView />);
    expect(screen.queryByRole("dialog")).toBeNull();
    context.room.requestQueue = [aya, ben];
    rerender(<LecturerView />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(context.room.handleRemoveRequest).not.toHaveBeenCalled();
    click("Remove Ben Lim");
    click("Remove");
    expect(context.room.handleRemoveRequest).toHaveBeenCalledWith("ben");
  });

  it("does not carry a pause confirmation across a disconnect", () => {
    const { rerender } = render(<LecturerView />);
    click("Pause session");
    expect(screen.getByRole("dialog")).toBeTruthy();
    const live = context.room;
    context.room = { ...live, status: "offline", error: "Lost connection", isActive: false, isConnected: false };
    rerender(<LecturerView />);
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Reconnect");
    expect(live.reconnect).toHaveBeenCalledOnce();
    context.room = live;
    rerender(<LecturerView />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(live.handleToggle).not.toHaveBeenCalled();
  });

  it("requires confirmation for a kick and respects Cancel", () => {
    render(<LecturerView />);
    click("Kick Aya Tan");
    click("Cancel");
    expect(context.room.handleKick).not.toHaveBeenCalled();
    click("Kick Aya Tan");
    click("Kick");
    expect(context.room.handleKick).toHaveBeenCalledWith("aya");
  });
});
