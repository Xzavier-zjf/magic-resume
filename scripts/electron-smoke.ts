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

  // AI tailoring: paste a job description, reuse an existing resume's
  // identity/media, and save a separate version. The model call is mocked.
  let capturedGeneratePayload: any = null;
  await page.route("**/api/resume-generate", async (route) => {
    capturedGeneratePayload = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        resume: {
          title: "模型标题",
          basic: {
            name: "模型编造的名字",
            title: "高级后端工程师",
            email: "invented@example.test"
          },
          education: [
            {
              school: "真实大学",
              major: "计算机科学",
              degree: "本科",
              startDate: "2018",
              endDate: "2022",
              description: ["主修课程"]
            }
          ],
          experience: [
            {
              company: "真实公司",
              position: "工程师",
              date: "2022 - 至今",
              details: ["按岗位要求改写的真实经历"]
            }
          ],
          projects: [
            {
              name: "真实项目",
              role: "负责人",
              date: "2024",
              description: ["项目成果"]
            }
          ],
          skills: ["TypeScript", "Node.js"],
          selfEvaluation: ["能够快速定位问题"]
        },
        missingInformation: ["团队规模"],
        match: {
          score: 88,
          verdict: "strong",
          strengths: ["TypeScript 与 Node.js 经验", "本地优先项目经验"],
          gaps: ["缺少团队规模与预算数据"]
        },
        greeting:
          "您好，我有后端开发经验，熟悉 TypeScript、Node.js 和本地优先应用，期待与您进一步沟通。",
        followUp: "您好，想跟进一下这个岗位的招聘进度，方便的话期待您的回复。",
        selfIntroduction:
          "我是一名后端工程师，主要使用 TypeScript 和 Node.js，注重可靠交付与用户体验。"
      })
    });
  });
  let jobImportCalls = 0;
  let capturedJobImportPayload: any = null;
  await page.route("**/api/job-description-import", async (route) => {
    capturedJobImportPayload = route.request().postDataJSON();
    jobImportCalls += 1;
    const alternative = jobImportCalls === 2;
    const analyzeResult = jobImportCalls >= 3;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        result: analyzeResult
          ? {
              company: "分析公司",
              targetRole: "数据分析师",
              jobDescription: "分析岗位 JD"
            }
          : alternative
          ? {
              company: "另一家公司",
              targetRole: "另一个岗位",
              jobDescription: "识别到的另一份 JD"
            }
          : {
              company: "示例科技",
              targetRole: "高级后端工程师",
              jobDescription:
                "岗位职责：负责后端服务。任职要求：熟悉 TypeScript、Node.js 与分布式系统。"
            }
      })
    });
  });
  const readGenerateForm = () =>
    page.evaluate(() => ({
      company:
        (document.querySelector("#generate-company") as HTMLInputElement | null)
          ?.value ?? "",
      targetRole:
        (document.querySelector("#generate-role") as HTMLInputElement | null)
          ?.value ?? "",
      jobDescription:
        (
          document.querySelector(
            "#generate-jd"
          ) as HTMLTextAreaElement | null
        )?.value ?? "",
      notes:
        (
          document.querySelector(
            "#generate-notes"
          ) as HTMLTextAreaElement | null
        )?.value ?? ""
    }));

  await page.goto(`${new URL(page.url()).origin}/app/dashboard/generate`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000
  });
  await page
    .getByRole("heading", { name: "按招聘要求生成简历" })
    .waitFor({ timeout: 30_000 });
  await page.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "JSON Avatar Import" }).click();
  await page
    .getByText("将复用这些个人信息", { exact: true })
    .waitFor({ timeout: 10_000 });
  await page.locator("#generate-notes").fill("补充的真实信息");

  const jobImageInput = page.locator(
    'input[type="file"][accept="image/png,image/jpeg,image/webp"]'
  );
  await jobImageInput.setInputFiles(resolve("public/avatar.png"));
  const imageFilledForm = await waitFor(
    "JD image recognition to auto-fill the form",
    async () => {
      const values = await readGenerateForm();
      return values.jobDescription.includes("分布式系统") ? values : false;
    },
    30_000
  );
  if (
    imageFilledForm.company !== "示例科技" ||
    imageFilledForm.targetRole !== "高级后端工程师" ||
    !imageFilledForm.jobDescription.includes("Node.js") ||
    imageFilledForm.notes !== "补充的真实信息"
  ) {
    throw new Error(
      `JD image auto-fill produced unexpected fields: ${JSON.stringify(imageFilledForm)}`
    );
  }
  if (
    !capturedJobImportPayload ||
    capturedJobImportPayload.modelType !== "deepseek" ||
    capturedJobImportPayload.model !== "deepseek-flash" ||
    capturedJobImportPayload.apiKey !== aiKeySentinel ||
    !Array.isArray(capturedJobImportPayload.images) ||
    capturedJobImportPayload.images.length !== 1 ||
    !String(capturedJobImportPayload.images[0]).startsWith(
      "data:image/jpeg;base64,"
    ) ||
    JSON.stringify(capturedJobImportPayload).length < 1000
  ) {
    throw new Error(
      `JD image recognition request was unexpected: ${JSON.stringify(
        capturedJobImportPayload
      ).slice(0, 300)}`
    );
  }
  await page
    .getByText("已从图片识别并填入", { exact: true })
    .first()
    .waitFor({ timeout: 10_000 });

  // Existing manual content must never be overwritten implicitly.
  await page.locator("#generate-jd").fill("我手动填写的招聘要求");
  await jobImageInput.setInputFiles(resolve("public/avatar.png"));
  await page
    .getByText("识别到不同内容", { exact: true })
    .first()
    .waitFor({ timeout: 20_000 });
  const conflictForm = await readGenerateForm();
  if (
    conflictForm.company !== "示例科技" ||
    conflictForm.targetRole !== "高级后端工程师" ||
    conflictForm.jobDescription !== "我手动填写的招聘要求"
  ) {
    throw new Error(
      `JD recognition overwrote manual content without confirmation: ${JSON.stringify(conflictForm)}`
    );
  }
  await page.getByRole("button", { name: "用识别结果替换" }).click();
  const replacedForm = await waitFor(
    "the recognized JD to replace the existing content after confirmation",
    async () => {
      const values = await readGenerateForm();
      return values.company === "另一家公司" ? values : false;
    }
  );
  if (
    replacedForm.targetRole !== "另一个岗位" ||
    replacedForm.jobDescription !== "识别到的另一份 JD"
  ) {
    throw new Error("Confirmed replacement did not apply the recognized fields.");
  }
  await page.getByRole("button", { name: "撤销填入" }).click();
  const restoredForm = await waitFor(
    "undo to restore the pre-recognition form values",
    async () => {
      const values = await readGenerateForm();
      return values.jobDescription === "我手动填写的招聘要求" ? values : false;
    }
  );
  if (
    restoredForm.company !== "示例科技" ||
    restoredForm.targetRole !== "高级后端工程师"
  ) {
    throw new Error("Undo did not restore every pre-recognition field.");
  }

  await page.locator("#generate-company").fill("示例科技");
  await page.locator("#generate-role").fill("高级后端工程师");
  await page
    .locator("#generate-jd")
    .fill("岗位职责：负责后端服务。任职要求：熟悉 TypeScript、Node.js 与分布式系统。");
  const beforeNavigation = await readGenerateForm();
  await page.getByText("AI服务商", { exact: true }).first().click();
  await page.waitForURL(/\/app\/dashboard\/ai(?:\/|$)/, { timeout: 15_000 });
  await page
    .getByText("AI 定制简历", { exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: "按招聘要求生成简历" })
    .waitFor({ timeout: 20_000 });
  const restoredDraft = await readGenerateForm();
  if (
    JSON.stringify(restoredDraft) !== JSON.stringify(beforeNavigation) ||
    restoredDraft.notes !== "补充的真实信息"
  ) {
    throw new Error(
      `Generate draft did not survive navigating to AI settings: ${JSON.stringify(restoredDraft)}`
    );
  }
  console.log(
    "JD screenshots auto-filled the form with conflict/undo protection; the draft survived navigation."
  );

  await page
    .getByRole("button", { name: "AI 生成定制简历" })
    .click();
  await page.getByText("定制简历已生成", { exact: true }).waitFor({ timeout: 20_000 });
  await page.getByText("团队规模", { exact: true }).waitFor({ timeout: 10_000 });
  await page
    .getByText("AI 岗位匹配评估", { exact: true })
    .waitFor({ timeout: 10_000 });
  await page.getByText(/88 \/ 100/).first().waitFor({ timeout: 10_000 });
  await page
    .getByText(
      "您好，我有后端开发经验，熟悉 TypeScript、Node.js 和本地优先应用，期待与您进一步沟通。",
      { exact: true }
    )
    .waitFor({ timeout: 10_000 });
  const clearedForm = await readGenerateForm();
  if (
    clearedForm.company ||
    clearedForm.targetRole ||
    clearedForm.jobDescription ||
    clearedForm.notes
  ) {
    throw new Error(
      `Generate form was not cleared after a successful generation: ${JSON.stringify(clearedForm)}`
    );
  }
  if (
    (await page.getByRole("button", { name: "删除这张图片" }).count()) > 0
  ) {
    throw new Error(
      "Screenshot thumbnails were not cleared after a successful generation."
    );
  }
  await page.getByRole("button", { name: "保存到投递看板" }).click();
  await page
    .getByRole("button", { name: "查看投递看板" })
    .waitFor({ timeout: 10_000 });
  const savedApplication = await page.evaluate(() => {
    const raw = window.magicResumeDesktop!.getPreference("application-storage");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return (
      Object.values(parsed.state?.applications ?? {}).find(
        (application: any) =>
          application.company === "示例科技" &&
          application.position === "高级后端工程师"
      ) ?? null
    );
  });
  if (
    !savedApplication ||
    savedApplication.matchScore !== 88 ||
    savedApplication.matchVerdict !== "strong" ||
    typeof savedApplication.resumeId !== "string" ||
    !savedApplication.greeting?.includes("TypeScript") ||
    !savedApplication.followUp?.includes("招聘进度") ||
    !savedApplication.selfIntroduction?.includes("后端工程师") ||
    savedApplication.status !== "pending"
  ) {
    throw new Error(
      `AI application kit was not saved to the applications board: ${JSON.stringify(
        savedApplication
      ).slice(0, 500)}`
    );
  }
  if (
    !capturedGeneratePayload ||
    capturedGeneratePayload.modelType !== "deepseek" ||
    capturedGeneratePayload.model !== "deepseek-flash" ||
    capturedGeneratePayload.apiKey !== aiKeySentinel ||
    capturedGeneratePayload.targetRole !== "高级后端工程师" ||
    !capturedGeneratePayload.jobDescription.includes("分布式系统") ||
    capturedGeneratePayload.baseResume?.basic?.name !== "JSON Import User" ||
    capturedGeneratePayload.baseResume?.basic?.photo !== undefined ||
    JSON.stringify(capturedGeneratePayload).includes("data:image")
  ) {
    throw new Error(
      `Tailored resume request was unexpected: ${JSON.stringify(
        capturedGeneratePayload
      ).slice(0, 500)}`
    );
  }
  await page.getByRole("button", { name: "继续编辑简历" }).click();
  await waitFor("the tailored resume to open in the workbench", async () =>
    /\/app\/workbench\//.test(page!.url())
  );
  const variant = await waitFor(
    "the tailored resume to reach the renderer",
    async () => {
      const raw = await page!.evaluate(() =>
        localStorage.getItem("resume-storage")
      );
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return (
        Object.values(parsed.state.resumes).find(
          (resume: any) =>
            resume.title === "示例科技 · 高级后端工程师" &&
            resume.sourceResumeId === jsonResume.id
        ) || false
      );
    },
    30_000
  );
  if (
    variant.id === jsonResume.id ||
    variant.basic?.photo !== jsonResume.basic.photo ||
    variant.basic?.name !== "JSON Import User" ||
    variant.basic?.email !== jsonResume.basic?.email ||
    variant.certificates?.[0]?.url !== jsonResume.basic.photo ||
    variant.jobDescription?.includes("分布式系统") !== true ||
    variant.skillContent?.includes("Node.js") !== true ||
    variant.selfEvaluationContent?.includes("能够快速定位问题") !== true
  ) {
    throw new Error("Tailored resume did not preserve personal media or apply AI content.");
  }
  const persistedVariant = await waitFor(
    "the tailored resume to be saved to the desktop repository",
    async () => {
      try {
        const stored = await repository.get(variant.id);
        return stored.basic.photo === jsonResume.basic.photo ? stored : false;
      } catch {
        return false;
      }
    },
    20_000
  );
  if (
    persistedVariant.basic.photo !== jsonResume.basic.photo ||
    persistedVariant.certificates[0]?.url !== jsonResume.basic.photo ||
    persistedVariant.sourceResumeId !== jsonResume.id
  ) {
    throw new Error("Tailored resume was not persisted with its photo and certificates.");
  }
  const sourceAfter = await repository.get(jsonResume.id);
  if (
    sourceAfter.targetRole ||
    sourceAfter.basic.name !== "JSON Import User" ||
    sourceAfter.basic.photo !== pdfResume.basic.photo
  ) {
    throw new Error("The source resume was modified while generating a tailored variant.");
  }
  await page.unroute("**/api/resume-generate");
  await page.getByText("已本地保存", { exact: true }).first().waitFor({ timeout: 15_000 });
  if ((await page.getByText("未备份", { exact: true }).count()) > 0) {
    throw new Error("Desktop editor still shows the browser backup warning.");
  }
  console.log("AI tailoring reused identity/media, saved a new resume and kept the source intact.");

  // Export the tailored resume as the image resume used by many job platforms
  // and by get_jobs (resume.jpg).
  const jpgPath = join(tempRoot, "resume-export.jpg");
  await app.evaluate(({ session }, savePath) => {
    session.defaultSession.on("will-download", (_event, item) => {
      item.setSavePath(savePath);
    });
  }, jpgPath);
  await page.getByRole("button", { name: "导出", exact: true }).first().click();
  await page.getByText("图片简历 JPG", { exact: true }).click({ force: true });
  const jpgBytes = await waitFor(
    "the JPG image resume download",
    async () => {
      try {
        const buffer = await readFile(jpgPath);
        return buffer.length > 5000 &&
          buffer[0] === 0xff &&
          buffer[1] === 0xd8
          ? buffer
          : false;
      } catch {
        return false;
      }
    },
    30_000
  );
  console.log("JPG image resume exported:", jpgBytes.length);

  // The same importer is available on the job analysis page and fills its
  // target role and JD without touching the rest of the form.
  await page.goto(`${new URL(page.url()).origin}/app/dashboard/analyze`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000
  });
  await page
    .getByRole("heading", { name: "岗位分析", exact: true })
    .waitFor({ timeout: 30_000 });
  await page
    .locator('input[type="file"][accept="image/png,image/jpeg,image/webp"]')
    .setInputFiles(resolve("public/avatar.png"));
  const analyzeRecognition = await waitFor(
    "image recognition on the job analysis page",
    async () => {
      const role = await page.locator("#analyze-target-role").inputValue();
      if (role === "数据分析师") return { conflict: false };
      const conflictButton = page.getByRole("button", {
        name: "用识别结果替换"
      });
      return (await conflictButton.count()) > 0 ? { conflict: true } : false;
    },
    30_000
  );
  if (analyzeRecognition.conflict) {
    await page.getByRole("button", { name: "用识别结果替换" }).click();
  }
  await waitFor("the analysis page to apply the recognized role", async () => {
    const role = await page.locator("#analyze-target-role").inputValue();
    const jd = await page.locator("#analyze-jd").inputValue();
    return role === "数据分析师" && jd === "分析岗位 JD";
  });
  console.log("The analysis page image import filled its target role and JD.");

  // The generated application and its AI materials are visible on the
  // applications board, and a portable job kit exported by MCP can be imported.
  const jobKitPath = join(tempRoot, "job-kit.json");
  await writeFile(
    jobKitPath,
    JSON.stringify({
      kind: "magic-resume-job-kit",
      schemaVersion: 1,
      company: "导入公司",
      position: "AI 工程师",
      jobDescription: "导入的岗位 JD",
      jobUrl: "https://example.test/job",
      greeting: "导入的打招呼语",
      followUp: "导入的跟进语",
      selfIntroduction: "导入的自我介绍",
      matchScore: 77,
      matchVerdict: "possible",
      strengths: ["TypeScript"],
      gaps: ["Kubernetes"],
      resumeId: variant.id,
      notes: "来自求职包"
    })
  );
  await page.goto(`${new URL(page.url()).origin}/app/dashboard/applications`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000
  });
  await page
    .getByRole("heading", { name: "投递看板", exact: true })
    .waitFor({ timeout: 30_000 });
  await page.getByText("示例科技", { exact: true }).first().waitFor({ timeout: 15_000 });
  await page.getByText("AI 匹配 88 分", { exact: true }).first().waitFor({ timeout: 10_000 });
  await page
    .locator('input[type="file"][accept=".json,application/json"]')
    .setInputFiles(jobKitPath);
  await page.getByText("导入公司", { exact: true }).first().waitFor({ timeout: 15_000 });
  await page
    .getByText("导入的打招呼语", { exact: true })
    .first()
    .waitFor({ timeout: 10_000 });
  const applications = await page.evaluate(() => {
    const raw = window.magicResumeDesktop!.getPreference("application-storage");
    return raw ? Object.values(JSON.parse(raw).state?.applications ?? {}) : [];
  });
  const generatedApplication = (applications as any[]).find(
    (item) => item.company === "示例科技"
  );
  const importedApplication = (applications as any[]).find(
    (item) => item.company === "导入公司"
  );
  if (
    !generatedApplication ||
    generatedApplication.matchScore !== 88 ||
    generatedApplication.matchVerdict !== "strong" ||
    !generatedApplication.greeting?.includes("TypeScript") ||
    typeof generatedApplication.resumeId !== "string"
  ) {
    throw new Error("Generated AI application record was not saved to the board.");
  }
  if (
    !importedApplication ||
    importedApplication.matchScore !== 77 ||
    importedApplication.matchVerdict !== "possible" ||
    importedApplication.greeting !== "导入的打招呼语" ||
    importedApplication.followUp !== "导入的跟进语" ||
    importedApplication.selfIntroduction !== "导入的自我介绍" ||
    importedApplication.resumeId !== variant.id ||
    importedApplication.jobUrl !== "https://example.test/job"
  ) {
    throw new Error("Imported job kit was not linked and saved correctly.");
  }
  console.log(
    "AI application materials and an imported MCP job kit are shown on the applications board."
  );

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
