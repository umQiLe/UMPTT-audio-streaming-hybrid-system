export async function loadClassroomConfig() {
  const response = await fetch("/api/classroom/config", {
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Classroom configuration unavailable.");
  const data = await response.json();
  const options = {};
  for (const field of ["apiKey", "projectId", "appId", "authDomain"]) {
    if (typeof data?.[field] !== "string" || !data[field].trim()) throw new Error("Incomplete web configuration.");
    options[field] = data[field];
  }
  return options;
}

export function signInMessage(code) {
  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in was cancelled. Try again when you’re ready.";
    case "auth/popup-blocked":
      return "Allow pop-ups for this classroom and try again.";
    case "auth/unauthorized-domain":
      return "Ask the host to add this classroom hostname to Firebase Authentication’s authorized domains.";
    case "auth/operation-not-allowed":
      return "Ask the host to enable Google sign-in in Firebase Authentication.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
    case "auth/app-not-authorized":
    case "auth/configuration-not-found":
      return "Ask the host to check the Firebase web app settings and API key restrictions.";
    case "auth/network-request-failed":
      return "Google sign-in could not be reached. Check your connection and try again.";
    case "auth/web-storage-unsupported":
      return "Allow browser storage for this classroom and try again.";
    default:
      return "Could not sign in. Try again or ask the host to check Google sign-in.";
  }
}
