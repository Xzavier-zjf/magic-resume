import { createJSONStorage, type StateStorage } from "zustand/middleware";

const desktopStateStorage: StateStorage = {
  getItem: (name) => {
    const api = typeof window !== "undefined" ? window.magicResumeDesktop : undefined;
    if (!api) return null;
    const stored = api.getPreference(name);
    if (stored !== null) return stored;
    // Best-effort one-time migration from earlier desktop builds that kept
    // origin-scoped localStorage. This only succeeds when the loopback port
    // happens to be reused; otherwise returning null falls back to defaults.
    try {
      const legacy = window.localStorage.getItem(name);
      if (legacy !== null) {
        api.setPreference(name, legacy);
        window.localStorage.removeItem(name);
        return legacy;
      }
    } catch {
      // Storage may be unavailable while the page is initializing.
    }
    return null;
  },
  setItem: (name, value) => {
    const api = typeof window !== "undefined" ? window.magicResumeDesktop : undefined;
    if (api && !api.setPreference(name, value)) {
      console.error(`Unable to persist desktop preference: ${name}`);
    }
  },
  removeItem: (name) => {
    const api = typeof window !== "undefined" ? window.magicResumeDesktop : undefined;
    if (api && !api.removePreference(name)) {
      console.error(`Unable to remove desktop preference: ${name}`);
    }
  }
};

/**
 * Desktop windows are served from a random loopback port each launch, so
 * origin-scoped localStorage cannot persist preferences across sessions.
 * Desktop builds use a file-backed IPC store; the web build keeps Zustand's
 * default localStorage storage.
 */
export const desktopPersistStorage =
  typeof window !== "undefined" && window.magicResumeDesktop
    ? createJSONStorage(() => desktopStateStorage)
    : undefined;
