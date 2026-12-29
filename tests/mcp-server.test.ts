import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  ResumeRepository,
  createBlankResume,
  writeDataDirPreference
} from "@magic-resume/core";

let dataDir: string;
let client: Client;
let transport: StdioClientTransport;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "magic-resume-mcp-"));
  const entry = resolve("packages/mcp-server/dist/index.mjs");
  transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: {
      ...(process.env as Record<string, string>),
      MAGIC_RESUME_DATA_DIR: dataDir
    },
    stderr: "pipe"
  });
  client = new Client({ name: "magic-resume-test", version: "1.0.0" });
  await client.connect(transport);
});

afterEach(async () => {
  await client.close().catch(() => undefined);
  await rm(dataDir, { recursive: true, force: true });
});

const payload = (result: Awaited<ReturnType<Client["callTool"]>>) => {
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content.find((item) => item.type === "text")?.text ?? "{}";
  return JSON.parse(text) as Record<string, any>;
};

const call = async (name: string, args: Record<string, unknown> = {}) =>
  payload(await client.callTool({ name, arguments: args }));

describe("Magic Resume MCP over stdio", () => {
  it("lists the documented tools and templates", async () => {
    const tools = await client.listTools();
    expect(tools.tools.map((tool) => tool.name).sort()).toEqual(
      [
        "create_resume",
        "create_resume_variant",
        "export_resume",
        "get_resume",
        "list_resumes",
        "list_templates",
        "update_resume",
        "validate_resume"
      ].sort()
    );
    const templates = await call("list_templates");
    expect(templates.templates.map((template: { id: string }) => template.id)).toContain("classic");
    const listed = await call("list_resumes");
    expect(listed.resumes).toEqual([]);
    expect(listed.dataDir).toBe(resolve(dataDir));
  });

  it("keeps MCP storage independent from the desktop preference and accepts --data-dir", async () => {
    const appData = join(dataDir, "appdata");
    const desktopCustomDir = join(dataDir, "desktop custom", "桌面目录");
    const mcpCustomDir = join(dataDir, "mcp custom", "MCP目录");
    writeDataDirPreference(desktopCustomDir, { APPDATA: appData }, "win32");
    const {
      MAGIC_RESUME_DATA_DIR: _ignoredDataDir,
      ...parentEnv
    } = process.env as Record<string, string>;
    void _ignoredDataDir;
    const childEnv = { ...parentEnv, APPDATA: appData };
    const entry = resolve("packages/mcp-server/dist/index.mjs");

    const standalone = new Client({
      name: "magic-resume-independent-test",
      version: "1.0.0"
    });
    try {
      await standalone.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [entry],
          env: childEnv,
          stderr: "pipe"
        })
      );
      const result = await standalone.callTool({
        name: "list_resumes",
        arguments: {}
      });
      // The desktop app's saved custom directory must not affect standalone MCP.
      expect(payload(result).dataDir).toBe(join(appData, "MagicResume", "data"));
      expect(payload(result).dataDir).not.toBe(resolve(desktopCustomDir));
    } finally {
      await standalone.close().catch(() => undefined);
    }

    const explicit = new Client({
      name: "magic-resume-explicit-dir-test",
      version: "1.0.0"
    });
    try {
      await explicit.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [entry, "--data-dir", mcpCustomDir],
          env: childEnv,
          stderr: "pipe"
        })
      );
      const result = await explicit.callTool({
        name: "list_resumes",
        arguments: {}
      });
      expect(payload(result).dataDir).toBe(resolve(mcpCustomDir));
    } finally {
      await explicit.close().catch(() => undefined);
    }
  });

  it("lets an Agent create, read, update, validate and export a resume", async () => {
    const created = await call("create_resume", {
      title: "Senior Backend Engineer",
      locale: "en",
      templateId: "modern",
      targetRole: "Backend Engineer",
      basic: { name: "Ada Lovelace", email: "ada@example.test" }
    });
    expect(created.ok).toBe(true);
    expect(created.resume.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(created.resume.revision).toBe(0);
    expect(created.resume.basic.photo).toBe("");

    const updated = await call("update_resume", {
      id: created.resume.id,
      expectedRevision: 0,
      patch: {
        basic: { title: "Staff Engineer", location: "London" },
        skillContent: "<ul><li>TypeScript, Node.js, PostgreSQL</li></ul>",
        experience: [
          {
            company: "Analytical Engine Lab",
            position: "Software Engineer",
            date: "2022 - Present",
            details: "<ul><li>Built reliable local-first services.</li></ul>"
          }
        ],
        education: [
          {
            school: "University of London",
            major: "Computer Science",
            startDate: "2018-09",
            endDate: "2022-06"
          }
        ]
      }
    });
    expect(updated.ok).toBe(true);
    expect(updated.resume.revision).toBe(1);
    expect(updated.resume.basic.name).toBe("Ada Lovelace");
    expect(updated.resume.experience[0].id).toBeTruthy();
    expect(updated.validation.valid).toBe(true);

    const read = await call("get_resume", { id: created.resume.id });
    expect(read.resume.revision).toBe(1);
    expect(read.resume.experience[0].company).toBe("Analytical Engine Lab");
    expect(read.resume.basic.photo).toBeUndefined();
    expect(read.resume.basic.hasPhoto).toBe(false);

    const exported = await call("export_resume", {
      id: created.resume.id,
      format: "markdown"
    });
    const text = await readFile(exported.path, "utf8");
    expect(text).toContain("Ada Lovelace");
    expect(text).toContain("Analytical Engine Lab");
    expect(exported.path.startsWith(resolve(dataDir, "exports"))).toBe(true);
  });

  it("rejects stale revisions and invalid content without modifying files", async () => {
    const created = await call("create_resume", { title: "Conflict test" });
    const id = created.resume.id;
    const first = await call("update_resume", {
      id,
      expectedRevision: 0,
      patch: { basic: { name: "First writer" } }
    });
    expect(first.ok).toBe(true);

    const stale = await client.callTool({
      name: "update_resume",
      arguments: {
        id,
        expectedRevision: 0,
        patch: { basic: { name: "Stale writer" } }
      }
    });
    expect(stale.isError).toBe(true);
    const stalePayload = payload(stale);
    expect(stalePayload.error.code).toBe("REVISION_CONFLICT");
    expect(stalePayload.error.details.currentRevision).toBe(1);
    expect((await call("get_resume", { id })).resume.basic.name).toBe("First writer");

    const invalid = await client.callTool({
      name: "update_resume",
      arguments: {
        id,
        expectedRevision: 1,
        patch: {
          education: [
            {
              school: "A",
              major: "B",
              startDate: "2024-09",
              endDate: "2020-06"
            }
          ]
        }
      }
    });
    expect(invalid.isError).toBe(true);
    const invalidPayload = payload(invalid);
    expect(invalidPayload.error.code).toBe("INVALID_RESUME");
    expect(
      invalidPayload.error.details.issues.some(
        (issue: { code: string }) => issue.code === "INVALID_DATE_RANGE"
      )
    ).toBe(true);
    expect((await call("get_resume", { id })).resume.revision).toBe(1);

    const traversal = await client.callTool({
      name: "get_resume",
      arguments: { id: "../../secret" }
    });
    expect(traversal.isError).toBe(true);
    expect(payload(traversal).error.code).toBe("INVALID_ID");
  });

  it("never exposes or overwrites base64 profile and certificate images", async () => {
    const repo = new ResumeRepository({ dataDir });
    const created = createBlankResume({
      title: "Media test",
      basic: { name: "Original", photo: "data:image/png;base64,TOP_SECRET_PHOTO" }
    });
    created.certificates = [
      { id: "cert-1", url: "data:image/png;base64,TOP_SECRET_CERT", width: 60 }
    ];
    const stored = await repo.create(created);

    const read = await call("get_resume", { id: stored.id });
    const serialized = JSON.stringify(read);
    expect(serialized).not.toContain("TOP_SECRET_PHOTO");
    expect(serialized).not.toContain("TOP_SECRET_CERT");
    expect(read.resume.basic.hasPhoto).toBe(true);
    expect(read.resume.certificates[0].hasImage).toBe(true);

    // Even a hand-crafted direct call cannot smuggle media through basic.
    const forbidden = await client.callTool({
      name: "update_resume",
      arguments: {
        id: stored.id,
        expectedRevision: 0,
        patch: { basic: { photo: "replacement" } }
      }
    });
    expect(forbidden.isError).toBe(true);

    const updated = await call("update_resume", {
      id: stored.id,
      expectedRevision: 0,
      patch: { basic: { name: "Changed" }, education: [] }
    });
    expect(updated.ok).toBe(true);
    const onDisk = await repo.get(stored.id);
    expect(onDisk.basic.photo).toBe("data:image/png;base64,TOP_SECRET_PHOTO");
    expect(onDisk.certificates[0].url).toBe("data:image/png;base64,TOP_SECRET_CERT");
  });

  it("creates a tailored variant that preserves media without changing the source resume", async () => {
    const repo = new ResumeRepository({ dataDir });
    const created = createBlankResume({
      title: "Base resume",
      locale: "en",
      basic: {
        name: "Ada",
        email: "ada@example.test",
        photo: "data:image/png;base64,TOP_SECRET_PHOTO"
      }
    });
    created.targetRole = "Backend Engineer";
    created.jobDescription = "Old job description";
    created.certificates = [
      { id: "cert-1", url: "data:image/png;base64,TOP_SECRET_CERT", width: 60 }
    ];
    created.experience = [
      {
        id: "exp-1",
        company: "Engine Lab",
        position: "Software Engineer",
        date: "2022 - Present",
        details: "<ul><li>Built local-first services.</li></ul>",
        visible: true
      }
    ];
    created.customData = {
      portfolio: [
        {
          id: "custom-1",
          title: "Portfolio",
          subtitle: "",
          dateRange: "2025",
          description: "Keep this custom section",
          visible: true
        }
      ]
    };
    const stored = await repo.create(created);
    const updatedSource = await call("update_resume", {
      id: stored.id,
      expectedRevision: 0,
      patch: { basic: { name: "Ada Lovelace" } }
    });
    expect(updatedSource.ok).toBe(true);

    const variant = await call("create_resume_variant", {
      sourceResumeId: stored.id,
      targetRole: "Senior Backend Engineer",
      jobDescription: "New job description"
    });
    expect(variant.ok).toBe(true);
    expect(variant.sourceResumeId).toBe(stored.id);
    expect(variant.resume.id).not.toBe(stored.id);
    expect(variant.resume.revision).toBe(0);
    expect(variant.resume.sourceResumeId).toBe(stored.id);
    expect(variant.resume.title).toContain("Senior Backend Engineer");
    expect(variant.resume.targetRole).toBe("Senior Backend Engineer");
    expect(variant.resume.jobDescription).toBe("New job description");
    expect(variant.resume.analysisHistory).toEqual([]);
    expect(variant.resume.basic.name).toBe("Ada Lovelace");
    expect(variant.resume.basic.email).toBe("ada@example.test");
    expect(variant.resume.basic.photo).toBeUndefined();
    expect(variant.resume.basic.hasPhoto).toBe(true);
    expect(variant.resume.certificates[0].hasImage).toBe(true);
    expect(variant.resume.experience[0].id).toBe("exp-1");
    expect(variant.resume.customData.portfolio[0].description).toBe(
      "Keep this custom section"
    );
    expect(variant.mediaPreserved).toEqual({ photo: true, certificates: 1 });
    const serialized = JSON.stringify(variant);
    expect(serialized).not.toContain("TOP_SECRET_PHOTO");
    expect(serialized).not.toContain("TOP_SECRET_CERT");

    const cloneOnDisk = await repo.get(variant.resume.id);
    expect(cloneOnDisk.basic.photo).toBe("data:image/png;base64,TOP_SECRET_PHOTO");
    expect(cloneOnDisk.certificates[0].url).toBe(
      "data:image/png;base64,TOP_SECRET_CERT"
    );

    const sourceOnDisk = await repo.get(stored.id);
    expect(sourceOnDisk.revision).toBe(1);
    expect(sourceOnDisk.targetRole).toBe("Backend Engineer");
    expect(sourceOnDisk.jobDescription).toBe("Old job description");
    expect(sourceOnDisk.basic.name).toBe("Ada Lovelace");

    // The new variant is a normal editable resume at revision 0.
    const tailored = await call("update_resume", {
      id: variant.resume.id,
      expectedRevision: 0,
      patch: { skillContent: "<ul><li>Distributed systems</li></ul>" }
    });
    expect(tailored.ok).toBe(true);
    expect(tailored.resume.revision).toBe(1);
    expect((await repo.get(variant.resume.id)).basic.photo).toBe(
      "data:image/png;base64,TOP_SECRET_PHOTO"
    );

    // Omitting a JD clears the previous application's JD in the clone.
    const second = await call("create_resume_variant", {
      sourceResumeId: stored.id
    });
    expect(second.resume.jobDescription).toBeUndefined();
    expect(second.resume.targetRole).toBe("Backend Engineer");

    const listed = await call("list_resumes");
    const variantSummary = listed.resumes.find(
      (item: { id: string }) => item.id === variant.resume.id
    );
    expect(variantSummary?.versionName).toBe("Senior Backend Engineer");
    expect(variantSummary?.sourceResumeId).toBe(stored.id);
    const sourceSummary = listed.resumes.find(
      (item: { id: string }) => item.id === stored.id
    );
    expect(sourceSummary?.sourceResumeId).toBeUndefined();
  });
});
