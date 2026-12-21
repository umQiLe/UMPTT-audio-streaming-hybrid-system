import { roster } from "./roster.js";

const role = new URLSearchParams(window.location.search).get("as");
const person = Object.hasOwn(roster, role) ? roster[role] : null;
export const auth = {};
export function configureFirebase() { return auth; }

export function onAuthStateChanged(_auth, next) {
  const user = person && {
    ...person,
    displayName: person.name,
    getIdToken: async () => role,
  };
  let active = true;
  queueMicrotask(() => { if (active) next(user); });
  return () => { active = false; };
}

export const logout = () => window.location.assign("/");
export const signInWithGoogle = logout;
