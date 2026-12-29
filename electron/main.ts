import electron from "electron";
import type {
  BrowserWindow as BrowserWindowType,
  IpcMainInvokeEvent
} from "electron";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RepositoryError,
  ResumeRepository,
  RevisionConflictError,
  getConfigFilePath,
  getDefaultDataDir,
  readDataDirPreference,
  resolveDesktopDataDir
} from "@magic-resume/core";
import type {
  DesktopRepositoryEvent,
  DesktopRuntimeInfo,
  DesktopSaveResult
} from "../src/types/desktop";
import { startServer } from "../server-core.mjs";
import {
  changeDesktopDataDir,
  flushRenderer
} from "./dataDirManager";
import {
  applyApplicationMenu,
  localeForMenu,
  type AppLocale
} from "./appMenu";
import {
  readDesktopPreference,
  removeDesktopPreference,
  writeDesktopPreference
} from "./preferences";

const electronApi = electron as typeof import("electron");
const { app, BrowserWindow, dialog, ipcMain, session, shell } = electronApi;

let mainWindow: BrowserWindowType | null = null;
let repository: ResumeRepository;
let appOrigin = "";
let runtimeInfo: DesktopRuntimeInfo;
let stopWatching: (() => void) | null = null;
let httpServer: import("node:http").Server | null = null;
let allowWindowClose = false;
let currentMenuLocale: AppLocale = localeForMenu(app.getLocale());

const APP_ID = "io.github.xzavierzjf.magicresume";
const moduleDir = dirname(fileURLToPath(import.meta.url));
if (process.env.MAGIC_RESUME_USER_DATA_DIR?.trim()) {
  app.setPath("userData", resolve(process.env.MAGIC_RESUME_USER_DATA_DIR.trim()));
}

const isTrustedSender = (event: IpcMainInvokeEvent) => {
  const url = event.senderFrame?.url || "";
  return Boolean(appOrigin) && url.startsWith(appOrigin);
};

const errorPayload = (error: unknown) => {
  if (error instanceof RepositoryError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details
    };
  }
  return {
    code: "INTERNAL_ERROR",
    message: error instanceof Error ? error.message : String(error)
  };
};

const startWatching = () => {
  stopWatching?.();
  stopWatching = repository.watch((event: DesktopRepositoryEvent) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("magic:resumes-changed", event);
    }
  });
};

const stopWatchingRepository = () => {
  stopWatching?.();
  stopWatching = null;
};

const registerIpc = () => {
  ipcMain.handle("magic:get-runtime-info", (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return runtimeInfo;
  });

  ipcMain.handle("magic:list-resumes", async (event) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const result = await repository.list();
    return { ...result, dataDir: repository.dataDir };
  });

  ipcMain.handle(
    "magic:save-resume",
    async (
      event,
      input: { resume?: unknown; expectedRevision?: unknown }
    ): Promise<DesktopSaveResult> => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      try {
        const resume = input?.resume as Parameters<ResumeRepository["save"]>[0];
        if (!resume || typeof resume !== "object") {
          return {
            ok: false,
            error: { code: "INVALID_INPUT", message: "Missing resume payload." }
          };
        }
        const expectedRevision =
          typeof input.expectedRevision === "number"
            ? input.expectedRevision
            : undefined;
        const saved = await repository.save(resume, expectedRevision);
        return { ok: true, resume: saved };
      } catch (error) {
        if (error instanceof RevisionConflictError) {
          let current;
          try {
            if (
              input?.resume &&
              typeof input.resume === "object" &&
              "id" in input.resume
            ) {
              current = await repository.get(String(input.resume.id));
            }
          } catch {
            // The renderer will show the conflict without the latest copy.
          }
          return { ok: false, error: errorPayload(error), current };
        }
        return { ok: false, error: errorPayload(error) };
      }
    }
  );

  ipcMain.handle("magic:delete-resume", async (event, id: unknown) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    try {
      await repository.delete(String(id));
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: { code: errorPayload(error).code, message: errorPayload(error).message }
      };
    }
  });

  ipcMain.handle(
    "magic:change-data-dir",
    async (event, options?: { useDefault?: boolean }) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      return changeDesktopDataDir(mainWindow, options, {
        runtimeInfo,
        stopWatching: stopWatchingRepository,
        startWatching,
        beforeExit: () => {
          allowWindowClose = true;
          if (httpServer) {
            httpServer.close();
            httpServer = null;
          }
        }
      });
    }
  );

  ipcMain.handle("magic:set-locale", (event, locale: unknown) => {
    if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (locale !== "zh" && locale !== "en") return;
    currentMenuLocale = locale;
    applyApplicationMenu(locale);
  });

  ipcMain.on("magic:get-preference", (event, key: unknown) => {
    if (
      !event.senderFrame ||
      !event.senderFrame.url.startsWith(appOrigin)
    ) {
      event.returnValue = null;
      return;
    }
    try {
      event.returnValue = { value: readDesktopPreference(String(key)) };
    } catch (error) {
      console.error("Unable to read desktop preference:", error);
      event.returnValue = null;
    }
  });

  ipcMain.on(
    "magic:set-preference",
    (event, input: { key?: unknown; value?: unknown }) => {
      if (
        !event.senderFrame ||
        !event.senderFrame.url.startsWith(appOrigin)
      ) {
        event.returnValue = false;
        return;
      }
      try {
        writeDesktopPreference(String(input?.key), String(input?.value ?? ""));
        event.returnValue = true;
      } catch (error) {
        console.error("Unable to write desktop preference:", error);
        event.returnValue = false;
      }
    }
  );

  ipcMain.on("magic:remove-preference", (event, key: unknown) => {
    if (
      !event.senderFrame ||
      !event.senderFrame.url.startsWith(appOrigin)
    ) {
      event.returnValue = false;
      return;
    }
    try {
      removeDesktopPreference(String(key));
      event.returnValue = true;
    } catch (error) {
      console.error("Unable to remove desktop preference:", error);
      event.returnValue = false;
    }
  });
};

const createWindow = () => {
  allowWindowClose = false;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: "#f9f9f7",
    title: "Magic Resume",
    webPreferences: {
      preload: join(moduleDir, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  let closeFlushStarted = false;
  mainWindow.on("close", (event) => {
    const win = mainWindow;
    if (allowWindowClose || !win || win.webContents.isDestroyed()) return;
    event.preventDefault();
    if (closeFlushStarted) return;
    closeFlushStarted = true;
    void flushRenderer(win).finally(() => {
      allowWindowClose = true;
      if (!win.isDestroyed()) win.close();
    });
  });

  const openExternal = (url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore malformed URLs.
    }
  };

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(appOrigin)) {
      event.preventDefault();
      openExternal(url);
    }
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    console.error("Magic Resume renderer exited:", details.reason);
  });

  void mainWindow.loadURL(`${appOrigin}/zh`);
};

const configureDownloads = () => {
  session.defaultSession.on("will-download", (_event, item, webContents) => {
    if (!webContents.getURL().startsWith(appOrigin)) return;
    try {
      item.setSaveDialogOptions({
        title: "保存导出文件",
        defaultPath: join(app.getPath("downloads"), item.getFilename())
      });
    } catch (error) {
      console.warn("Unable to configure save dialog:", error);
    }
  });
};

const bootstrap = async () => {
  const appRoot = app.getAppPath();
  const preference = readDataDirPreference();
  const dataDirLocked = Boolean(process.env.MAGIC_RESUME_DATA_DIR?.trim());
  runtimeInfo = {
    dataDir: resolveDesktopDataDir(),
    defaultDataDir: getDefaultDataDir(),
    configPath: getConfigFilePath(),
    isCustomDataDir: Boolean(preference) && !dataDirLocked,
    dataDirLocked,
    version: app.getVersion(),
    platform: process.platform,
    nodeVersion: process.versions.node
  };

  repository = new ResumeRepository({ dataDir: runtimeInfo.dataDir });
  await repository.ensureDirectories();

  const running = await startServer({
    port: 0,
    host: "127.0.0.1",
    clientDir: join(appRoot, "dist", "client")
  });
  httpServer = running.server;
  appOrigin = running.url;

  registerIpc();
  configureDownloads();
  startWatching();
  applyApplicationMenu(currentMenuLocale);

  createWindow();
};

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await bootstrap();
      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    } catch (error) {
      console.error("Magic Resume failed to start:", error);
      dialog.showErrorBox(
        "Magic Resume 启动失败",
        `${error instanceof Error ? error.message : String(error)}\n\n请重新安装或查看应用日志。`
      );
      app.quit();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    stopWatchingRepository();
    if (httpServer) {
      httpServer.close();
      httpServer = null;
    }
  });
}
