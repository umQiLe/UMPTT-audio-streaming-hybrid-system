import { afterEach, expect, it, vi } from "vitest";
import { readPreference, savePreference, resetPreferences } from "./preferences";

afterEach(() => {
  resetPreferences();
  vi.unstubAllGlobals();
});

it("only touches the three named preferences, including on reset", () => {
  const entries = new Map([["other-setting", "unchanged"]]);
  const storage = {
    getItem: vi.fn((key) => entries.get(key) ?? null),
    setItem: vi.fn((key, value) => entries.set(key, value)),
    removeItem: vi.fn((key) => entries.delete(key)),
  };
  vi.stubGlobal("localStorage", storage);
  savePreference("theme", "dark");
  savePreference("showMascot", false);
  expect(readPreference("showMascot")).toBe("false");
  expect(readPreference("other-setting")).toBeNull();
  savePreference("other-setting", "changed");
  resetPreferences();
  expect(storage.removeItem.mock.calls.flat()).toEqual(["theme", "lecturer_sound_enabled", "showMascot"]);
  expect([...entries]).toEqual([["other-setting", "unchanged"]]);
});

it("keeps settings usable when the browser has disabled local storage", () => {
  const denied = () => { throw new Error("Storage blocked"); };
  vi.stubGlobal("localStorage", { getItem: denied, setItem: denied, removeItem: denied });
  expect(readPreference("lecturer_sound_enabled")).toBeNull();
  savePreference("lecturer_sound_enabled", false);
  expect(readPreference("lecturer_sound_enabled")).toBe("false");
  resetPreferences();
  expect(readPreference("lecturer_sound_enabled")).toBeNull();
});
