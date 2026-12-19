// These three preferences are the only entries owned by the classroom UI.
// Storage may be blocked by browser policy. Keep controls usable in that tab.
const keys = ["theme", "lecturer_sound_enabled", "showMascot"];
const inMemory = new Map();

export function readPreference(key) {
  if (!keys.includes(key)) return null;
  if (inMemory.has(key)) return inMemory.get(key);
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function savePreference(key, value) {
  if (!keys.includes(key)) return;
  const text = String(value);
  try {
    localStorage.setItem(key, text);
    inMemory.delete(key);
  } catch {
    inMemory.set(key, text);
  }
}

export function resetPreferences() {
  for (const key of keys) {
    try {
      localStorage.removeItem(key);
      inMemory.delete(key);
    } catch {
      inMemory.set(key, null);
    }
  }
}
