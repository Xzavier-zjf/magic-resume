import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
const externalUserDataDir = process.env.MAGIC_RESUME_SMOKE_USER_DATA_DIR;
const userDataDir = externalUserDataDir || join(tempRoot, "electron-user-data");
const repository = new ResumeRepository({ dataDir });
let app: ElectronApplication | undefined;
let page: Page | undefined;
const launchEnv = {
  ...(process.env as Record<string, string>),
  APPDATA: appData,
  MAGIC_RESUME_USER_DATA_DIR: userDataDir,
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

  const aiKeySentinel = "smoke-test-key-not-a-real-secret";
  await page.evaluate((marker) => {
    const key = "ai-config-storage";
    const saved = window.magicResumeDesktop!.getPreference(key);
    const persisted = saved
      ? JSON.parse(saved)
      : { state: {}, version: 0 };
    persisted.state = {
      ...persisted.state,
      selectedModel: "deepseek",
      deepseekApiKey: marker,
      deepseekModelId: "deepseek-flash",
      providerModels: {
        ...(persisted.state.providerModels ?? {}),
        deepseek: [
          {
            id: "smoke-deepseek",
            name: "Smoke DeepSeek",
            modelId: "deepseek-flash",
            apiEndpoint: "https://api.deepseek.com/v1",
            apiKey: marker,
            supportsVision: true,
            showApiKey: false
          }
        ]
      },
      selectedProviderModelIds: {
        ...(persisted.state.selectedProviderModelIds ?? {}),
        deepseek: "smoke-deepseek"
      }
    };
    window.magicResumeDesktop!.setPreference(key, JSON.stringify(persisted));
  }, aiKeySentinel);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.goto(`${origin}/app/dashboard/resumes`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000
  });
  await page.getByText("我的简历", { exact: true }).first().waitFor({ timeout: 30_000 });

  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const pdfPage = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdfPage.drawText("Magic Resume PDF Import Fixture", {
    x: 48,
    y: 780,
    size: 16,
    font
  });
  const avatarPng = await readFile(resolve("public/avatar.png"));
  const embeddedAvatar = await pdf.embedPng(avatarPng);
  pdfPage.drawImage(embeddedAvatar, { x: 430, y: 650, width: 100, height: 100 });
  const pdfPath = join(tempRoot, "avatar-import-fixture.pdf");
  await writeFile(pdfPath, await pdf.save());

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const avatarBox = {
    present: true,
    page: 1,
    x: 430 / pageWidth,
    y: (pageHeight - 750) / pageHeight,
    width: 100 / pageWidth,
    height: 100 / pageHeight
  };
  let capturedImportPayload: any = null;
  await page.route("**/api/resume-import", async (route) => {
    capturedImportPayload = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        resume: {
          title: "PDF Avatar Import",
          photo: avatarBox,
          basic: {
            name: "PDF Import User",
            title: "Engineer",
            email: "pdf@example.test"
          },
          education: [],
          experience: [],
          projects: [],
          skills: ["PDF parsing"]
        }
      })
    });
  });

  await page
    .locator('input[type="file"][accept=".pdf,application/pdf"]')
    .setInputFiles(pdfPath);
  const pdfResume = await waitFor("PDF import with avatar to reach the renderer", async () => {
    const raw = await page!.evaluate(() => localStorage.getItem("resume-storage"));
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const found = Object.values(parsed.state.resumes).find(
      (resume: any) => resume.title === "PDF Avatar Import"
    ) as any;
    return found?.basic?.photo?.startsWith("data:image/") ? found : false;
  }, 45_000);
  if (
    !capturedImportPayload ||
    capturedImportPayload.modelType !== "deepseek" ||
    !Array.isArray(capturedImportPayload.images) ||
    capturedImportPayload.images.length !== 1 ||
    !capturedImportPayload.images[0].startsWith("data:image/jpeg;base64,")
  ) {
    throw new Error("PDF import did not send rendered pages through the DeepSeek-compatible payload.");
  }
  await page.unroute("**/api/resume-import");
  const avatarInfo = await page.evaluate(async () => {
    const raw = localStorage.getItem("resume-storage");
    const parsed = JSON.parse(raw!);
    const found = Object.values(parsed.state.resumes).find(
      (resume: any) => resume.title === "PDF Avatar Import"
    ) as any;
    const image = new Image();
    await new Promise<void>((resolveImage, rejectImage) => {
      image.onload = () => resolveImage();
      image.onerror = () => rejectImage(new Error("Avatar data URL failed to decode"));
      image.src = found.basic.photo;
    });
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      bytes: found.basic.photo.length
    };
  });
  if (
    avatarInfo.width < 64 ||
    avatarInfo.height < 64 ||
    avatarInfo.width > 512 ||
    avatarInfo.height > 512
  ) {
    throw new Error(`Unexpected avatar crop dimensions: ${JSON.stringify(avatarInfo)}`);
  }
  await waitFor("PDF-imported avatar to persist in the desktop repository", async () => {
    const list = await repository.list();
    const stored = list.resumes.find((resume) => resume.title === "PDF Avatar Import");
    return stored?.basic.photo === pdfResume.basic.photo ? stored : false;
  });
  console.log("PDF worker loaded; avatar crop persisted:", avatarInfo);

  await page.goto(`${origin}/app/dashboard/resumes`, {
    waitUntil: "domcontentloaded"
  });
  await page.getByText("我的简历", { exact: true }).first().waitFor({ timeout: 30_000 });
  await page
    .locator('input[type="file"][accept=".json,application/json"]')
    .setInputFiles({
      name: "avatar-import.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          title: "JSON Avatar Import",
          templateId: "modern",
          basic: { name: "JSON Import User", photo: pdfResume.basic.photo },
          certificates: [
            { id: "cert-import", url: pdfResume.basic.photo, width: 70 }
          ]
        })
      )
    });
  const jsonResume = await waitFor("JSON import with avatar to reach the renderer", async () => {
    const raw = await page!.evaluate(() => localStorage.getItem("resume-storage"));
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const found = Object.values(parsed.state.resumes).find(
      (resume: any) => resume.title === "JSON Avatar Import"
    ) as any;
    return found || false;
  }, 45_000);
  if (
    jsonResume.basic.photo !== pdfResume.basic.photo ||
    jsonResume.certificates?.[0]?.url !== pdfResume.basic.photo
  ) {
    throw new Error("JSON import did not preserve the avatar or certificate image data.");
  }
  await waitFor("JSON-imported media to persist in the desktop repository", async () => {
    const list = await repository.list();
    const stored = list.resumes.find((resume) => resume.title === "JSON Avatar Import");
    return stored?.basic.photo === pdfResume.basic.photo ? stored : false;
  });
  console.log("JSON import preserved avatar and certificate image data.");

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
    const resumes = Object.values(JSON.parse(raw).state.resumes) as any[];
    return (
      resumes.length >= 4 &&
      resumes.some(
        (resume) =>
          resume.title === "PDF Avatar Import" &&
          resume.basic?.photo?.startsWith("data:image/")
      ) &&
      resumes.some((resume) => resume.title === "JSON Avatar Import")
    );
  });
  console.log("Restart persistence verified.");
  const persistedAiConfig = await page.evaluate(() => {
    const raw = window.magicResumeDesktop!.getPreference("ai-config-storage");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      key: parsed?.state?.deepseekApiKey,
      model: parsed?.state?.providerModels?.deepseek?.[0]?.modelId,
      supportsVision: parsed?.state?.providerModels?.deepseek?.[0]?.supportsVision
    };
  });
  if (
    persistedAiConfig?.key !== aiKeySentinel ||
    persistedAiConfig?.model !== "deepseek-flash" ||
    persistedAiConfig?.supportsVision !== true
  ) {
    throw new Error(
      `AI provider configuration did not survive an application restart: ${JSON.stringify(
        persistedAiConfig
      )}`
    );
  }
  console.log("AI API key and DeepSeek vision settings survive a restart.");
  const preferenceFile = join(
    userDataDir,
    "desktop-preferences",
    "ai-config-storage.json"
  );
  const preferenceFileContents = await readFile(preferenceFile, "utf8");
  if (
    !preferenceFileContents.includes(aiKeySentinel) ||
    !preferenceFileContents.includes("deepseek-flash")
  ) {
    throw new Error("AI settings were not stored in the stable desktop preference file.");
  }
  console.log("Stable desktop preference file verified:", preferenceFile);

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
