import { classroomRequest } from "../services/classroomApi";

// Mirror the room's admission policy for early feedback in the UI.
// The server still verifies every connection and report request.
export function classroomRole(user) {
  if (typeof user?.uid !== "string" || !user.uid.trim() || user.uid.length > 128
    || user.emailVerified === false || user.email_verified === false
    || typeof user.email !== "string") return "unauthorized";

  const match = user.email.trim().toLowerCase().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!match || match[1].startsWith(".") || match[1].endsWith(".") || match[1].includes("..")) {
    return "unauthorized";
  }
  if (["siswa.um.edu.my", "siswa-old.um.edu.my"].includes(match[2])) return "student";
  if (["um.edu.my", "gmail.com"].includes(match[2])) return "lecturer";
  return "unauthorized";
}

// Ask the server before displaying any classroom controls. A cached Google
// session can still belong to someone outside this classroom's host list.
export async function checkClassroomRole(user, signal) {
  const expected = classroomRole(user);
  if (expected === "unauthorized") return expected;
  const response = await classroomRequest(user, "classroom/access", signal);
  if (response.status === 403) return "unauthorized";
  if (!response.ok) throw new Error("Could not confirm classroom access.");
  const { role } = await response.json();
  return role === expected ? role : "unauthorized";
}
