import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";

// Only the browser configuration comes from the classroom server. This keeps
// the bundle independent of the host and lets a new setup work without a rebuild.
export let auth;

export function configureFirebase(options) {
  if (!auth) auth = getAuth(initializeApp(options));
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export const logout = () => signOut(auth);
