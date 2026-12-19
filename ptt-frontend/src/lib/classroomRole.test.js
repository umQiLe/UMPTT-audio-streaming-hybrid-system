import { describe, expect, it } from "vitest";
import { classroomRole } from "./classroomRole";

describe("classroom role feedback", () => {
  it.each([
    [" teacher@UM.EDU.MY ", "lecturer"],
    ["demo@gmail.com", "lecturer"],
    ["student@siswa.um.edu.my", "student"],
    ["legacy@SISWA-OLD.UM.EDU.MY", "student"],
  ])("recognizes %s independent of case and whitespace", (email, role) => {
    expect(classroomRole({ uid: "demo", email })).toBe(role);
  });

  it.each([
    null, {}, { email: "user@um.edu.my" }, { uid: " ", email: "a@um.edu.my" },
    { uid: "demo", email: 123 }, { uid: "demo", email: "a@example.test" },
    { uid: "demo", email: "user..name@um.edu.my" },
    { uid: "demo", email: ".user@um.edu.my" },
    { uid: "demo", email: "user@um.edu.my", emailVerified: false },
    { uid: "demo", email: "user@siswa.um.edu.my", email_verified: false },
  ])("refuses incomplete, unsupported and unverified profiles", (person) => {
    expect(classroomRole(person)).toBe("unauthorized");
  });
});
