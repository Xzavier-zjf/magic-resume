import electron from "electron";
import type { BrowserWindow, IpcMainEvent } from "electron";
import { resolve } from "node:path";
import {
  ResumeRepository,
  hasResumeData,
  isPathWithin,
  isSamePath,
  migrateRepositoryData,
  readDataDirPreference,
  resolveConfigDir,
  writeDataDirPreference
} from "@magic-resume/core";
import type {
  DesktopChangeDataDirResult,
  DesktopRuntimeInfo
} from "../src/types/desktop";

const { app, dialog } = electron as typeof import("electron");

export const flushRenderer = (win: BrowserWindow, timeoutMs = 2_500) =>
  new Promise<void>((resolveFlush) => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) {
      resolveFlush();
      return;
    }
    const requestId = `flush-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      electron.ipcMain.removeListener("magic:flush-complete", onFlushComplete);
      resolveFlush();
    };
    const onFlushComplete = (
      flushEvent: IpcMainEvent,
      completedId: string
    ) => {
      if (flushEvent.sender === win.webContents && completedId === requestId) {
        finish();
      }
    };
    const timeout = setTimeout(finish, timeoutMs);
    electron.ipcMain.on("magic:flush-complete", onFlushComplete);
    win.webContents.send("magic:flush-request", requestId);
  });

const showConfirm = async (
  win: BrowserWindow,
  options: {
    title: string;
    message: string;
    detail: string;
    confirmLabel: string;
  }
) => {
  const result = await dialog.showMessageBox(win, {
    type: "question",
    title: options.title,
    message: options.message,
    detail: options.detail,
    buttons: [options.confirmLabel, "取消"],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  return result.response === 0;
};

export interface ChangeDataDirContext {
  runtimeInfo: DesktopRuntimeInfo;
  stopWatching: () => void;
  startWatching: () => void;
  beforeExit: () => void;
}

export const changeDesktopDataDir = async (
  win: BrowserWindow | null,
  options: { useDefault?: boolean } | undefined,
  context: ChangeDataDirContext
): Promise<DesktopChangeDataDirResult> => {
  const { runtimeInfo } = context;
  if (runtimeInfo.dataDirLocked) {
    return {
      ok: false,
      error: {
        code: "DATA_DIR_LOCKED",
        message:
          "The data directory is fixed by the MAGIC_RESUME_DATA_DIR environment variable."
      }
    };
  }
  if (!win || win.isDestroyed()) {
    return {
      ok: false,
      error: { code: "NO_WINDOW", message: "The application window is unavailable." }
    };
  }

  let target: string;
  if (options?.useDefault) {
    target = resolve(runtimeInfo.defaultDataDir);
  } else {
    const picked = await dialog.showOpenDialog(win, {
      title: "选择 Magic Resume 简历数据目录",
      buttonLabel: "使用此目录",
      properties: ["openDirectory", "createDirectory"]
    });
    if (picked.canceled || !picked.filePaths[0]) {
      return { ok: false, canceled: true };
    }
    target = resolve(picked.filePaths[0]);
  }

  const current = resolve(runtimeInfo.dataDir);
  const configDir = resolve(resolveConfigDir());
  if (isSamePath(target, current)) {
    return {
      ok: false,
      error: {
        code: "SAME_DIRECTORY",
        message: "This directory is already the active resume data directory."
      }
    };
  }
  if (isPathWithin(configDir, target)) {
    return {
      ok: false,
      error: {
        code: "INVALID_DIRECTORY",
        message:
          "The application config directory (or one of its parents) cannot be used as the resume data directory."
      }
    };
  }
  if (isPathWithin(target, current) || isPathWithin(current, target)) {
    return {
      ok: false,
      error: {
        code: "NESTED_DIRECTORY",
        message:
          "The new data directory cannot be inside the current data directory, or contain it."
      }
    };
  }

  const targetHasData = hasResumeData(target);
  const sourceHasData = hasResumeData(current);
  const isDefaultTarget = isSamePath(target, runtimeInfo.defaultDataDir);
  const previousPreference = readDataDirPreference() ?? null;
  let migrated = false;

  if (targetHasData) {
    const confirmed = await showConfirm(win, {
      title: "使用已有简历数据",
      message: "目标目录中已经有简历数据。",
      detail:
        "切换后将使用目标目录中的简历，不会合并或删除当前目录的数据。应用会重新启动，正在使用 MCP 的 Agent 也需要重启才能读取新目录。",
      confirmLabel: "使用目标目录并重启"
    });
    if (!confirmed) return { ok: false, canceled: true };
    await flushRenderer(win);
    try {
      writeDataDirPreference(isDefaultTarget ? null : target);
    } catch (error) {
      return {
        ok: false,
        error: {
          code: "CONFIG_WRITE_FAILED",
          message: error instanceof Error ? error.message : String(error)
        }
      };
    }
  } else {
    const confirmed = await showConfirm(win, {
      title: "更改简历数据目录",
      message: sourceHasData
        ? "将把当前简历、备份和导出迁移到新目录。"
        : "将把简历数据目录切换到该文件夹。",
      detail:
        "迁移会先复制并校验数据，再移除旧目录中的简历数据。应用会重新启动；正在使用 MCP 的 Agent 也需要重启才能读取新目录。",
      confirmLabel: sourceHasData ? "迁移并重启" : "切换并重启"
    });
    if (!confirmed) return { ok: false, canceled: true };

    await flushRenderer(win);
    context.stopWatching();
    try {
      writeDataDirPreference(isDefaultTarget ? null : target);
      if (sourceHasData) {
        await migrateRepositoryData(current, target);
        migrated = true;
      } else {
        await new ResumeRepository({ dataDir: target }).ensureDirectories();
      }
    } catch (error) {
      try {
        writeDataDirPreference(previousPreference);
      } catch (rollbackError) {
        console.error("Failed to roll back data directory preference:", rollbackError);
      }
      context.startWatching();
      console.error("Data directory migration failed:", error);
      return {
        ok: false,
        error: {
          code: "MIGRATION_FAILED",
          message: error instanceof Error ? error.message : String(error)
        }
      };
    }
  }

  context.stopWatching();
  context.beforeExit();
  app.relaunch();
  app.exit(0);
  return { ok: true, dataDir: target, migrated };
};
