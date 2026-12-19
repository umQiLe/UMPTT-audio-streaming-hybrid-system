import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classroomRequest } from "../classroomApi";

describe("classroom requests with a mock identity", () => {
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true })); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("uses a relative URL and rejects redirects for lecturer data", async () => {
    const user = { getIdToken: async () => "fictional-lecturer" };
    await classroomRequest(user, "session/current/stats");
    expect(fetch).toHaveBeenCalledWith("/api/session/current/stats", expect.objectContaining({
      cache: "no-store", redirect: "error", headers: { Authorization: "Bearer fictional-lecturer" },
    }));
  });

  it("can cancel during identity resolution and never starts a late request", async () => {
    const controller = new AbortController();
    let finish;
    const user = { getIdToken: () => new Promise((resolve) => { finish = resolve; }) };
    const task = classroomRequest(user, "system/info", controller.signal);
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
    finish("fictional-user");
    await Promise.resolve();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("times out a stalled identity provider", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const task = classroomRequest({ getIdToken: () => new Promise(() => {}) }, "system/info");
    expect(AbortSignal.timeout).toHaveBeenCalledWith(15000);
    deadline.abort(new DOMException("Deadline", "TimeoutError"));
    await expect(task).rejects.toMatchObject({ name: "TimeoutError" });
    expect(fetch).not.toHaveBeenCalled();
  });
});
