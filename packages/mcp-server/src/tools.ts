import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  RepositoryError,
  ResumeValidationError,
  RevisionConflictError,
  TEMPLATE_IDS
} from "@magic-resume/core";
import type { ResumeService } from "./service";

const shortText = (max = 500) => z.string().max(max);
const longText = z.string().max(30_000);
const optionalShort = (max = 500) => shortText(max).optional();
const optionalLong = () => longText.optional();
const optionalId = optionalShort(128);

const basicPatchSchema = z
  .object({
    name: optionalShort(200),
    title: optionalShort(300),
    email: optionalShort(320),
    phone: optionalShort(80),
    location: optionalShort(300),
    birthDate: optionalShort(40),
    employementStatus: optionalShort(120),
    githubKey: optionalShort(100),
    githubUseName: optionalShort(200),
    githubContributionsVisible: z.boolean().optional(),
    layout: z.enum(["left", "center", "right"]).optional(),
    icons: z.record(z.string(), z.string().max(80)).optional(),
    customFields: z
      .array(
        z
          .object({
            id: optionalId,
            label: optionalShort(120),
            value: shortText(2_000),
            icon: optionalShort(80),
            visible: z.boolean().optional(),
            custom: z.boolean().optional(),
            displayLabel: z.boolean().optional()
          })
          .strict()
      )
      .max(30)
      .optional()
  })
  .strict();

const educationInput = z
  .object({
    id: optionalId,
    school: shortText(300).min(1),
    major: shortText(300).min(1),
    degree: optionalShort(120),
    startDate: optionalShort(40),
    endDate: optionalShort(40),
    gpa: optionalShort(80),
    description: optionalLong(),
    visible: z.boolean().optional()
  })
  .strict();

const experienceInput = z
  .object({
    id: optionalId,
    company: shortText(300).min(1),
    position: shortText(300).min(1),
    date: optionalShort(100),
    details: optionalLong(),
    visible: z.boolean().optional()
  })
  .strict();

const projectInput = z
  .object({
    id: optionalId,
    name: shortText(300).min(1),
    role: optionalShort(200),
    date: optionalShort(100),
    description: optionalLong(),
    visible: z.boolean().optional(),
    link: optionalShort(2_000),
    linkLabel: optionalShort(200),
    linkVisible: z.boolean().optional()
  })
  .strict();

const customItemInput = z
  .object({
    id: optionalId,
    title: optionalShort(300),
    subtitle: optionalShort(300),
    dateRange: optionalShort(100),
    description: optionalLong(),
    visible: z.boolean().optional()
  })
  .strict();

const menuSectionInput = z
  .object({
    id: optionalId,
    title: shortText(120).min(1),
    icon: optionalShort(80),
    enabled: z.boolean().optional(),
    order: z.number().int().min(0).max(100).optional()
  })
  .strict();

const globalSettingsPatchSchema = z
  .object({
    themeColor: z.string().max(40).optional(),
    fontFamily: z.string().max(200).optional(),
    baseFontSize: z.number().min(8).max(48).optional(),
    pagePadding: z.number().min(0).max(200).optional(),
    paragraphSpacing: z.number().min(0).max(200).optional(),
    lineHeight: z.number().min(0.8).max(3).optional(),
    sectionSpacing: z.number().min(0).max(200).optional(),
    headerSize: z.number().min(8).max(72).optional(),
    subheaderSize: z.number().min(8).max(72).optional(),
    useIconMode: z.boolean().optional(),
    centerSubtitle: z.boolean().optional(),
    flexibleHeaderLayout: z.boolean().optional(),
    autoOnePage: z.boolean().optional(),
    skillLayout: z.enum(["single", "columns"]).optional()
  })
  .strict();

const resumePatchSchema = z
  .object({
    title: shortText(200).min(1).optional(),
    versionName: optionalShort(120),
    targetRole: optionalShort(200),
    jobDescription: z.string().max(30_000).optional(),
    templateId: z
      .string()
      .refine(
        (value) => (TEMPLATE_IDS as readonly string[]).includes(value),
        "Unknown templateId. Call list_templates to see valid IDs."
      )
      .optional(),
    skillContent: optionalLong(),
    selfEvaluationContent: optionalLong(),
    basic: basicPatchSchema.optional(),
    education: z.array(educationInput).max(50).optional(),
    experience: z.array(experienceInput).max(100).optional(),
    projects: z.array(projectInput).max(100).optional(),
    customData: z
      .record(z.string().max(128), z.array(customItemInput).max(50))
      .optional(),
    menuSections: z.array(menuSectionInput).max(50).optional(),
    globalSettings: globalSettingsPatchSchema.optional()
  })
  .strict();

const success = (data: Record<string, unknown>) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  structuredContent: data
});

const failure = (error: unknown) => {
  const code =
    error instanceof RepositoryError
      ? error.code
      : error instanceof ResumeValidationError
        ? "INVALID_RESUME"
        : "INTERNAL_ERROR";
  const details =
    error instanceof ResumeValidationError
      ? { issues: error.issues }
      : error instanceof RepositoryError
        ? error.details
        : undefined;
  const hint =
    code === "REVISION_CONFLICT"
      ? "Call get_resume again, merge your intended changes into the latest content, then retry with the new revision."
      : undefined;
  const payload = {
    ok: false,
    error: {
      code,
      message: error instanceof Error ? error.message : String(error),
      ...(details || hint
        ? { details: { ...(details ?? {}), ...(hint ? { hint } : {}) } }
        : {})
    }
  };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload
  };
};

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
};

const MUTATING = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false
};

export const registerTools = (server: McpServer, service: ResumeService) => {
  server.registerTool(
    "list_resumes",
    {
      title: "List resumes",
      description:
        "List resumes stored in the local Magic Resume data directory. Returns IDs, titles, templates, revision numbers and timestamps, plus versionName and sourceResumeId for tailored variants so you can tell them apart from the base resume. No model call is made and no API key is required.",
      inputSchema: {},
      annotations: READ_ONLY
    },
    async () => {
      try {
        return success(await service.listResumes());
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "get_resume",
    {
      title: "Read a resume",
      description:
        "Read one resume by ID. Binary media (profile photo and certificate images) is omitted and replaced with presence flags to keep context small. Always read again before updating, and pass the returned revision to update_resume.",
      inputSchema: {
        id: z.string().min(1).max(128).describe("Resume ID from list_resumes")
      },
      annotations: READ_ONLY
    },
    async ({ id }) => {
      try {
        return success({ resume: await service.getResume(id) });
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "list_templates",
    {
      title: "List resume templates",
      description:
        "List the template IDs accepted by create_resume and update_resume.",
      inputSchema: {},
      annotations: READ_ONLY
    },
    async () => {
      try {
        return success(service.listTemplates());
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "import_resume_json",
    {
      title: "Import a native resume JSON",
      description:
        "Import a native Magic Resume JSON export into local MCP storage. Pass the complete JSON produced by Magic Resume's JSON export (or a repository resume JSON) as content, either as raw JSON text or a parsed object. Do not extract, summarize or rewrite it: the server preserves all text, template, custom fields/sections, global settings and embedded base64 profile photo and certificate images. Each import creates a new independent resume with a fresh UUID and revision 0; existing resumes and the original file are never modified. The response reports media only as presence flags/counts; image data is never returned. This tool does not parse PDF, DOCX or plain image files and cannot import media separately. If the user only has those formats, ask for a native Magic Resume JSON export, or let them import it in the desktop app, or use create_resume/update_resume with text facts extracted by the Agent (profile photo and certificates cannot be written that way). Maximum content size is 12,000,000 characters. Typical flow: import_resume_json, then create_resume_variant with the returned resume ID, targetRole and jobDescription, then get_resume and update_resume on the new variant, then validate_resume.",
      inputSchema: {
        content: z
          .union([z.string(), z.record(z.string(), z.unknown())])
          .describe(
            "The complete native Magic Resume JSON export: raw JSON text or a top-level resume object (fields such as id, basic, education, experience, projects, certificates, customData). Do not wrap it or strip images."
          ),
        title: optionalShort(200).describe(
          "Optional title override for the imported copy; otherwise the JSON title is kept"
        ),
        locale: z
          .enum(["zh", "en"])
          .optional()
          .describe(
            "Fallback language for missing defaults; defaults to zh. Existing imported content is never translated."
          )
      },
      annotations: MUTATING
    },
    async (args) => {
      try {
        return success(await service.importResumeJson(args));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "create_resume",
    {
      title: "Create a resume",
      description:
        "Create a blank resume with generated UUID, timestamps, revision 0 and standard sections. Provide the candidate's real information only when it is known; do not invent employers, dates, metrics or contact details. Use update_resume to fill sections. A resume created here is immediately visible to the Magic Resume desktop app.",
      inputSchema: {
        title: shortText(200).min(1).describe("Resume title, e.g. the candidate name and target role"),
        locale: z.enum(["zh", "en"]).optional().describe("Content language, defaults to zh"),
        templateId: optionalShort(80).describe("Template ID from list_templates; defaults to classic"),
        targetRole: optionalShort(200),
        jobDescription: optionalShort(30_000).describe("Optional job description for tailoring"),
        basic: basicPatchSchema.optional().describe("Optional contact/basic fields; media is not accepted")
      },
      annotations: MUTATING
    },
    async (args) => {
      try {
        const resume = await service.createResume(args);
        return success({
          ok: true,
          resume,
          validation: {
            warnings: [
              "The resume is blank. Use update_resume with the revision above to add verified information."
            ]
          }
        });
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "update_resume",
    {
      title: "Update a resume",
      description:
        "Apply a partial update to an existing resume. Requires the current revision from get_resume; a stale revision returns REVISION_CONFLICT. Array fields (education, experience, projects, menuSections and each customData value) are REPLACED as a whole: read the current resume first, keep existing item IDs and content you do not intend to remove, and send the complete desired array. New items without an id receive a UUID. Content is validated before writing; invalid updates are rejected. Profile photos and certificate images are never modified.",
      inputSchema: {
        id: z.string().min(1).max(128),
        expectedRevision: z.number().int().nonnegative(),
        patch: resumePatchSchema.describe("Partial resume fields to change")
      },
      annotations: MUTATING
    },
    async ({ id, expectedRevision, patch }) => {
      try {
        const resume = await service.updateResume(id, expectedRevision, patch);
        const validation = await service.validateResume(id);
        return success({ ok: true, resume, validation });
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "create_resume_variant",
    {
      title: "Create a tailored resume variant",
      description:
        "Duplicate an existing resume into a new document for a specific job. The new resume keeps the candidate's personal information, profile photo, certificate images, custom sections and layout, gets a new UUID at revision 0, links to the source via sourceResumeId and starts with an empty analysis history. The original resume is never modified. Profile photo and certificate images are preserved in local storage but omitted from the response. Output language is not changed. Typical flow: list_resumes, get_resume(source), call create_resume_variant with the job's targetRole and jobDescription, then tailor the new resume with update_resume using the returned revision. Only use facts present in the source resume or explicitly supplied by the user; never invent employers, dates, metrics or contact details, and report job requirements the resume cannot support.",
      inputSchema: {
        sourceResumeId: z
          .string()
          .min(1)
          .max(128)
          .describe("Existing resume ID to copy personal information from"),
        title: optionalShort(200).describe("Optional title for the new resume"),
        targetRole: optionalShort(200).describe(
          "Target role for this application; defaults to the source resume's target role"
        ),
        jobDescription: optionalShort(30_000).describe(
          "Job responsibilities and requirements for this application. The source resume's old JD is always cleared."
        ),
        versionName: optionalShort(120).describe(
          "Optional version label shown in the app; defaults to the target role"
        )
      },
      annotations: MUTATING
    },
    async (args) => {
      try {
        return success(await service.createResumeVariant(args));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "validate_resume",
    {
      title: "Validate a resume",
      description:
        "Validate structure and content of a stored resume. Returns errors, warnings and informational suggestions. Layout remarks such as actual page count are not available in this headless tool; check the final page count in the desktop app before exporting.",
      inputSchema: {
        id: z.string().min(1).max(128)
      },
      annotations: READ_ONLY
    },
    async ({ id }) => {
      try {
        return success(await service.validateResume(id));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "export_job_application_kit",
    {
      title: "Export an AI job application kit",
      description:
        "Export a portable Magic Resume job kit JSON containing job context plus AI-generated application materials supplied by the connected Agent (this server never calls a model). Use it after tailoring a resume: pass company, position, full jobDescription, optional jobUrl/greeting/followUp/selfIntroduction/matchScore/matchVerdict/strengths/gaps/notes, and optional resumeId (the linked resume must already exist in MCP storage). Write only facts the user supplied or verified; never invent employers, dates, metrics, skills or achievements and never exaggerate. Writes under the MCP data directory's exports/job-kits folder and returns an absolute path. Import that JSON in Magic Resume's Applications page ('Import job kit') to add it to the local board; the resume link is kept only when the same resume ID exists there. No resume media is included in the kit.",
      inputSchema: {
        company: shortText(200).min(1).describe("Company name for this application"),
        position: shortText(200).min(1).describe("Job title / position"),
        jobDescription: optionalShort(30_000).describe("Full job description used for tailoring"),
        jobUrl: optionalShort(2_000).describe("Optional job posting URL"),
        source: optionalShort(200).describe("Optional source label, e.g. BOSS Zhipin"),
        greeting: optionalShort(4_000).describe(
          "First message to the recruiter, grounded in verified facts and written by the Agent"
        ),
        followUp: optionalShort(4_000).describe(
          "Short follow-up message when the recruiter has not replied"
        ),
        selfIntroduction: optionalShort(4_000).describe(
          "Short self-introduction for job platforms, grounded in verified facts"
        ),
        matchScore: z.number().int().min(0).max(100).optional().describe(
          "Agent-assessed overall match score from 0 to 100"
        ),
        matchVerdict: z.enum(["strong", "possible", "weak"]).optional(),
        strengths: z.array(shortText(500)).max(20).optional(),
        gaps: z.array(shortText(500)).max(20).optional(),
        resumeId: optionalId.describe(
          "Optional resume ID from MCP storage; typically the tailored variant to use for this application"
        ),
        notes: optionalShort(4_000).describe("Optional application notes")
      },
      annotations: MUTATING
    },
    async (args) => {
      try {
        return success(await service.exportJobApplicationKit(args));
      } catch (error) {
        return failure(error);
      }
    }
  );

  server.registerTool(
    "export_resume",
    {
      title: "Export a resume",
      description:
        "Export the native JSON or a Markdown rendering to the repository's exports directory and return the absolute file path. PDF is intentionally generated in the desktop/browser app where fonts and pagination can be checked visually.",
      inputSchema: {
        id: z.string().min(1).max(128),
        format: z.enum(["json", "markdown"]).describe("json keeps native data; markdown is readable text")
      },
      annotations: MUTATING
    },
    async ({ id, format }) => {
      try {
        return success({ ok: true, ...(await service.exportResume(id, format)) });
      } catch (error) {
        return failure(error);
      }
    }
  );
};
