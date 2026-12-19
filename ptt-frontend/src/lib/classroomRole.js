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
