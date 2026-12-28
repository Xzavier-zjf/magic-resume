import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RepositoryError,
  ResumeRepository,
  RevisionConflictError,
  createBlankResume,
  resolveDataDir,
  validateResume
} from "@magic-resume/core";

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "magic-resume-core-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("resume-core", () => {
  it("resolves the shared Windows data directory and honors the override", () => {
    const appData = join("C:\\Users", "demo", "AppData", "Roaming");
    expect(resolveDataDir(undefined, { APPDATA: appData }, "win32")).toBe(
      join(appData, "MagicResume", "data")
    );
    expect(
      resolveDataDir("D:\\custom-resume-data", { APPDATA: appData }, "win32")
    ).toBe("D:\\custom-resume-data");
    expect(
      resolveDataDir(
        undefined,
        { MAGIC_RESUME_DATA_DIR: "D:\\env-data", APPDATA: appData },
        "win32"
      )
    ).toBe("D:\\env-data");
  });

  it("creates a blank localized resume with standard sections", () => {
    const zh = createBlankResume({ title: "测试简历", now: new Date("2026-01-02T03:04:05Z") });
    expect(zh.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(zh.revision).toBe(0);
    expect(zh.schemaVersion).toBe(1);
    expect(zh.title).toBe("测试简历");
    expect(zh.basic.name).toBe("");
    expect(zh.education).toEqual([]);
    expect(zh.menuSections.map((section) => section.id)).toContain("experience");
    expect(validateResume(zh).valid).toBe(true);

    const en = createBlankResume({ locale: "en" });
    expect(en.title.startsWith("New Resume")).toBe(true);
    expect(() => createBlankResume({ templateId: "not-a-template" })).toThrow();
  });

  it("creates, lists, updates and locks revisions", async () => {
    const repo = new ResumeRepository({ dataDir, now: () => new Date("2026-02-03T04:05:06Z") });
    const resume = createBlankResume({ title: "Backend Engineer" });
    const created = await repo.create(resume);
    expect(created.revision).toBe(0);
    expect(created.updatedAt).toBe("2026-02-03T04:05:06.000Z");

    const listed = await repo.list();
    expect(listed.issues).toEqual([]);
    expect(listed.resumes).toHaveLength(1);

    const loaded = await repo.get(created.id);
    loaded.basic.name = "Ada";
    const saved = await repo.save(loaded, 0);
    expect(saved.revision).toBe(1);
    expect(saved.basic.name).toBe("Ada");

    loaded.basic.name = "Stale writer";
    await expect(repo.save(loaded, 0)).rejects.toBeInstanceOf(RevisionConflictError);
    await expect(repo.save(loaded, undefined)).rejects.toMatchObject({
      code: "ALREADY_EXISTS"
    });
    expect((await repo.get(created.id)).basic.name).toBe("Ada");
  });

  it("keeps bounded backups and leaves drafts saveable for the desktop editor", async () => {
    const repo = new ResumeRepository({ dataDir, backupLimit: 3 });
    const resume = createBlankResume({ title: "Draft" });
    let saved = await repo.create(resume);
    for (let index = 0; index < 5; index += 1) {
      saved.basic.name = `Edit ${index}`;
      saved = await repo.save(saved, saved.revision);
    }
    const backups = await readdir(join(dataDir, "backups", resume.id));
    expect(backups.length).toBeLessThanOrEqual(3);
    expect((await repo.get(resume.id)).revision).toBe(5);

    // The desktop editor must be able to persist an unfinished draft.
    saved.experience.push({
      id: "draft-exp",
      company: "",
      position: "",
      date: "",
      details: ""
    });
    saved = await repo.save(saved, saved.revision);
    expect(validateResume(saved).valid).toBe(false);
  });

  it("rejects path traversal and reports corrupt files without overwriting them", async () => {
    const repo = new ResumeRepository({ dataDir });
    await expect(repo.get("../outside")).rejects.toMatchObject({ code: "INVALID_ID" });
    await expect(repo.get("..\\outside")).rejects.toMatchObject({ code: "INVALID_ID" });

    await repo.ensureDirectories();
    const badPath = join(repo.resumesDir, "broken.json");
    await writeFile(badPath, "{not json", "utf8");
    const result = await repo.list();
    expect(result.resumes).toEqual([]);
    expect(result.issues).toEqual([
      expect.objectContaining({ file: "broken.json", code: "INVALID_RESUME" })
    ]);
    expect(await readFile(badPath, "utf8")).toBe("{not json");
    await expect(repo.save(createBlankResume(), 0)).rejects.toMatchObject({
      code: "NOT_FOUND"
    });
  });

  it("exports Markdown and native JSON and preserves photo media", async () => {
    const repo = new ResumeRepository({ dataDir });
    const resume = createBlankResume({
      title: "导出测试",
      basic: { name: "Ada Lovelace", photo: "data:image/png;base64,PHOTO" }
    });
    resume.experience = [
      {
        id: "exp-1",
        company: "Analytical Engine Lab",
        position: "Programmer",
        date: "1842 - 1843",
        details: "<ul><li>Wrote the first published algorithm.</li></ul>"
      }
    ];
    await repo.create(resume);
    const markdown = await repo.exportResume(resume.id, "markdown");
    const markdownText = await readFile(markdown.path, "utf8");
    expect(markdown.path.endsWith(".md")).toBe(true);
    expect(markdownText).toContain("Ada Lovelace");
    expect(markdownText).toContain("Analytical Engine Lab");
    expect(markdownText).not.toContain("PHOTO");

    const json = await repo.exportResume(resume.id, "json");
    expect(JSON.parse(await readFile(json.path, "utf8")).basic.photo).toBe(
      "data:image/png;base64,PHOTO"
    );
  });

  it("notifies watchers about externally written resumes", async () => {
    const repo = new ResumeRepository({ dataDir });
    const events: Array<{ type: string; id?: string }> = [];
    const stop = repo.watch((event) => events.push({ type: event.type, id: event.id }));
    await new Promise((resolve) => setTimeout(resolve, 250));
    const resume = await repo.create(createBlankResume({ title: "Watched" }));
    const deadline = Date.now() + 5_000;
    while (events.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    stop();
    expect(events.some((event) => event.type === "change" && event.id === resume.id)).toBe(true);
  });
});
