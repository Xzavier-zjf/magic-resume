import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { dirname, join } from "node:path";
import electron from "electron";

const { app } = electron as typeof import("electron");

export const DESKTOP_PREFERENCE_KEYS = new Set([
  "ai-config-storage",
  "application-storage"
]);
const MAX_PREFERENCE_BYTES = 2 * 1024 * 1024;

const getPreferencePath = (key: string) => {
  if (!DESKTOP_PREFERENCE_KEYS.has(key)) {
    throw new Error(`Unsupported desktop preference key: ${key}`);
  }
  // Do not use "preferences": Chromium already stores a file named
  // "Preferences" in userData, and Windows paths are case-insensitive.
  return join(app.getPath("userData"), "desktop-preferences", `${key}.json`);
};

export const readDesktopPreference = (key: string): string | null => {
  const filePath = getPreferencePath(key);
  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

export const writeDesktopPreference = (key: string, value: string) => {
  if (
    typeof value !== "string" ||
    Buffer.byteLength(value, "utf8") > MAX_PREFERENCE_BYTES
  ) {
    throw new Error("Desktop preference value is invalid or too large.");
  }
  const filePath = getPreferencePath(key);
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tempPath, value, "utf8");
    renameSync(tempPath, filePath);
  } catch (error) {
    try {
      rmSync(tempPath, { force: true });
    } catch {
      // Best-effort cleanup.
    }
    throw error;
  }
};

export const removeDesktopPreference = (key: string) => {
  rmSync(getPreferencePath(key), { force: true });
};
