import { contextBridge, ipcRenderer } from "electron";
import type {
  DesktopRepositoryEvent,
  MagicResumeDesktopApi
} from "../src/types/desktop";

const api: MagicResumeDesktopApi = {
  isDesktop: true,
  getRuntimeInfo: () => ipcRenderer.invoke("magic:get-runtime-info"),
  listResumes: () => ipcRenderer.invoke("magic:list-resumes"),
  saveResume: (input) => ipcRenderer.invoke("magic:save-resume", input),
  deleteResume: (id) => ipcRenderer.invoke("magic:delete-resume", id),
  changeDataDir: (options) =>
    ipcRenderer.invoke("magic:change-data-dir", options ?? {}),
  onResumesChanged: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: DesktopRepositoryEvent) => {
      listener(payload);
    };
    ipcRenderer.on("magic:resumes-changed", wrapped);
    return () => {
      ipcRenderer.removeListener("magic:resumes-changed", wrapped);
    };
  },
  onFlushRequested: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, requestId: string) => {
      listener(requestId);
    };
    ipcRenderer.on("magic:flush-request", wrapped);
    return () => {
      ipcRenderer.removeListener("magic:flush-request", wrapped);
    };
  },
  flushComplete: (requestId) => {
    ipcRenderer.send("magic:flush-complete", requestId);
  },
  setLocale: (locale) => ipcRenderer.invoke("magic:set-locale", locale),
  getPreference: (key) => ipcRenderer.sendSync("magic:get-preference", key),
  setPreference: (key, value) =>
    ipcRenderer.sendSync("magic:set-preference", { key, value }),
  removePreference: (key) =>
    ipcRenderer.sendSync("magic:remove-preference", key)
};

contextBridge.exposeInMainWorld("magicResumeDesktop", api);
