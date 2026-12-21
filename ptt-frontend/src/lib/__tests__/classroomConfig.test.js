import { afterEach, describe, expect, it, vi } from "vitest";
import { loadClassroomConfig, signInMessage } from "../classroomConfig";
import { checkClassroomRole } from "../classroomRole";

const fields = {
  apiKey: "fictional-public-browser-id",
  authDomain: "demo-classroom.firebaseapp.com",
  projectId: "demo-classroom",
  appId: "1:555555:web:123456789",
};
const host = { uid: "h", email: "lecturer@um.edu.my", emailVerified: true, getIdToken: async () => "fictional-host" };
const student = { ...host, uid: "s", email: "student@siswa.um.edu.my" };

afterEach(() => vi.unstubAllGlobals());

function response(body, status = 200) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("classroom boot", () => {
  it("loads only public web options from the same origin without cookies", async () => {
    const fetch = response({ ...fields, internal: true });
    expect(await loadClassroomConfig()).toEqual(fields);
    expect(fetch).toHaveBeenCalledWith("/api/classroom/config", expect.objectContaining({
      cache: "no-store", redirect: "error", credentials: "omit",
    }));
  });
  it.each(Object.keys(fields))("fails closed if %s is missing", async field => {
    response({ ...fields, [field]: null });
    await expect(loadClassroomConfig()).rejects.toThrow("Incomplete");
  });
  it("shows a recoverable failure if the server is down", async () => {
    response({}, 503);
    await expect(loadClassroomConfig()).rejects.toThrow("unavailable");
  });
  it("explains Google errors without showing provider details", () => {
    expect(signInMessage("auth/unauthorized-domain")).toMatch(/authorized domains/);
    expect(signInMessage("auth/popup-blocked")).toMatch(/pop-ups/);
    expect(signInMessage("auth/invalid-api-key")).toMatch(/web app/);
    expect(signInMessage("private provider details")).not.toContain("private");
  });
});

describe("server-confirmed role", () => {
  it("waits for the server to confirm a lecturer address", async () => {
    const fetch = response({ role: "lecturer" });
    expect(await checkClassroomRole(host)).toBe("lecturer");
    expect(fetch).toHaveBeenCalledWith("/api/classroom/access", expect.objectContaining({
      headers: { Authorization: "Bearer fictional-host" },
    }));
  });
  it("denies a locally eligible but unlisted lecturer", async () => {
    response({}, 403);
    expect(await checkClassroomRole(host)).toBe("unauthorized");
  });
  it("rejects unexpected role assignments", async () => {
    response({ role: "lecturer" });
    expect(await checkClassroomRole(student)).toBe("unauthorized");
  });
  it("distinguishes a server failure from an account denial", async () => {
    response({}, 500);
    await expect(checkClassroomRole(student)).rejects.toThrow("confirm");
  });
  it("skips the network for an unverified account", async () => {
    const fetch = response({});
    expect(await checkClassroomRole({ ...host, emailVerified: false })).toBe("unauthorized");
    expect(fetch).not.toHaveBeenCalled();
  });
});
