import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  ResumeRepository,
  createBlankResume,
  writeDataDirPreference
} from "@magic-resume/core";

const waitFor = async <T>(
  description: string,
  probe: () => Promise<T | null | undefined | false>,
  timeoutMs = 20_000
) => {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
  }
  throw new Error(
    `Timed out waiting for ${description}${
      lastError ? `: ${lastError instanceof Error ? lastError.message : String(lastError)}` : ""
    }`
  );
};

const tempRoot = await mkdtemp(join(tmpdir(), "magic-resume-desktop-"));
const appData = join(tempRoot, "appdata");
await mkdir(appData, { recursive: true });
const dataDir = join(tempRoot, "custom resume data", "中文目录");
writeDataDirPreference(dataDir, { APPDATA: appData }, "win32");
const repository = new ResumeRepository({ dataDir });
let app: ElectronApplication | undefined;
let page: Page | undefined;
const launchEnv = {
  ...(process.env as Record<string, string>),
  APPDATA: appData,
  MAGIC_RESUME_USER_DATA_DIR: join(tempRoot, "electron-user-data"),
  ELECTRON_DISABLE_SECURITY_WARNINGS: "true"
};
// Some agent/IDE shells set this globally; Electron would then behave like
// plain Node and never create a window.
delete launchEnv.ELECTRON_RUN_AS_NODE;
delete launchEnv.MAGIC_RESUME_DATA_DIR;
const packagedExecutable = process.env.MAGIC_RESUME_SMOKE_EXECUTABLE;
const launchOptions = {
  args: packagedExecutable ? [] : ["."],
  env: launchEnv,
  ...(packagedExecutable ? { executablePath: packagedExecutable } : {})
};

try {
  app = await electron.launch(launchOptions);
  page = await app.firstWindow({ timeout: 45_000 });
  const rendererErrors: string[] = [];
  page.on("pageerror", (error) => rendererErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") rendererErrors.push(message.text());
  });

  await page.waitForURL(/^http:\/\/(127\.0\.0\.1|localhost):\d+\//, {
    timeout: 45_000
  });
  await page.waitForLoadState("domcontentloaded");
  const origin = new URL(page.url()).origin;
  console.log("Desktop window loaded:", page.url());
  await page.goto(`${origin}/app/dashboard/resumes`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000
  });
  await page.getByText("我的简历", { exact: true }).first().waitFor({ timeout: 30_000 });
  console.log("Dashboard loaded.");
  await page.waitForTimeout(500);
  const browserBackupWarning = page.getByText("配置简历备份文件夹", { exact: false });
  if ((await browserBackupWarning.count()) > 0) {
    throw new Error("Desktop dashboard still shows the browser-directory backup warning.");
  }
  if ((await page.getByText("已备份文件夹", { exact: true }).count()) > 0) {
    throw new Error("Desktop dashboard still shows browser-directory sync status.");
  }
  console.log("Browser-directory backup notice is hidden in desktop mode.");
  const runtimeInfo = await page.evaluate(() =>
    window.magicResumeDesktop!.getRuntimeInfo()
  );
  if (resolve(runtimeInfo.dataDir) !== resolve(dataDir)) {
    throw new Error(`Desktop did not follow the saved data directory: ${runtimeInfo.dataDir}`);
  }
  if (!runtimeInfo.isCustomDataDir || runtimeInfo.dataDirLocked) {
    throw new Error("Desktop did not report the custom unlocked data directory.");
  }
  console.log("Saved data directory preference applied:", runtimeInfo.dataDir);
  await waitFor("the localized Chinese application menu", async () => {
    const labels = await app!.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()?.items.map((item) => item.label)
    );
    return labels?.[0] === "文件" ? labels : false;
  });
  console.log("Localized application menu verified.");

  const external = await repository.create(
    createBlankResume({
      title: "Agent 创建的测试简历",
      basic: { name: "外部写入者" }
    })
  );
  await waitFor("MCP-style external write to reach the renderer", async () => {
    const raw = await page!.evaluate(() => localStorage.getItem("resume-storage"));
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed?.state?.resumes?.[external.id]);
  });
  console.log("External repository write reached Zustand:", external.id);

  await page.getByRole("button", { name: "新建简历" }).first().click();
  await page.getByText("立即创建", { exact: true }).waitFor({ timeout: 10_000 });
  await page.getByText("立即创建", { exact: true }).click();
  await waitFor("the desktop editor to persist a UI-created resume", async () => {
    const files = await readdir(repository.resumesDir);
    return files.filter((file) => file.endsWith(".json")).length >= 2;
  });
  console.log("UI-created resume persisted to file:", await readdir(repository.resumesDir));

  const localState = await page.evaluate(() => {
    const raw = localStorage.getItem("resume-storage");
    const parsed = raw ? JSON.parse(raw) : null;
    return {
      count: parsed ? Object.keys(parsed.state.resumes).length : 0,
      hasDesktop: Boolean(window.magicResumeDesktop)
    };
  });
  console.log("Renderer state:", localState);
  if (!localState.hasDesktop) throw new Error("Preload bridge is unavailable.");
  if (localState.count < 2) throw new Error("Renderer did not receive all resumes.");

  await page.goto(`${origin}/app/dashboard/settings`, {
    waitUntil: "domcontentloaded"
  });
  await page.getByText("数据存储", { exact: true }).waitFor({ timeout: 20_000 });
  await page.getByRole("button", { name: "更改目录" }).waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "恢复默认目录" }).waitFor({ timeout: 10_000 });
  console.log("Desktop data storage card rendered.");

  const storedFiles = await readdir(repository.resumesDir);
  for (const file of storedFiles.filter((name) => name.endsWith(".json"))) {
    const parsed = JSON.parse(await readFile(join(repository.resumesDir, file), "utf8"));
    if (typeof parsed.revision !== "number") {
      throw new Error(`Missing revision in ${file}`);
    }
  }

  await app.close();
  app = undefined;

  app = await electron.launch(launchOptions);
  page = await app.firstWindow({ timeout: 45_000 });
  await page.waitForURL(/^http:\/\/(127\.0\.0\.1|localhost):\d+\//, {
    timeout: 45_000
  });
  await page.waitForLoadState("domcontentloaded");
  await waitFor("resumes to survive an application restart", async () => {
    const raw = await page!.evaluate(() => localStorage.getItem("resume-storage"));
    if (!raw) return false;
    return Object.keys(JSON.parse(raw).state.resumes).length >= 2;
  });
  console.log("Restart persistence verified.");

  const filteredErrors = rendererErrors.filter(
    (message) =>
      !/favicon|ERR_NAME_NOT_RESOLVED|fonts\.googleapis|fonts\.gstatic|Failed to load resource/i.test(
        message
      )
  );
  if (filteredErrors.length > 0) {
    console.warn("Renderer console errors (non-fatal):", filteredErrors.slice(0, 10));
  }
  console.log("ELECTRON SMOKE PASSED");
} finally {
  await app?.close().catch(() => undefined);
  await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
}
