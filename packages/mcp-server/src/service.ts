import {
  ResumeRepository,
  ResumeValidationError,
  RevisionConflictError,
  TemplateCatalog,
  CURRENT_SCHEMA_VERSION,
  createBlankResume,
  createEntryId,
  isKnownTemplate,
  JOB_KIT_KIND,
  JOB_KIT_SCHEMA_VERSION,
  normalizeImportedResume,
  parseJobKit,
  parseImportedResumeJson,
  validateResume,
  type ResumeData
} from "@magic-resume/core";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

type JsonObject = Record<string, unknown>;

export const stringPatchSchema = (max = 20_000) =>
  // The caller builds concrete schemas with Zod; this helper is exported only
  // to keep limits in one place for future tool additions.
  max;

const sanitizeResume = (resume: ResumeData) => {
  const sanitized = structuredClone(resume) as ResumeData & {
    basic: ResumeData["basic"] & { hasPhoto?: boolean };
  };
  sanitized.basic.hasPhoto = Boolean(resume.basic.photo);
  delete (sanitized.basic as Partial<ResumeData["basic"]>).photo;
  return {
    ...sanitized,
    certificates: resume.certificates.map((certificate) => ({
      id: certificate.id,
      width: certificate.width,
      hasImage: Boolean(certificate.url)
    }))
  };
};

const normalizeBasicPatch = (basic: JsonObject) => {
  const normalized = { ...basic };
  const customFields = normalized.customFields;
  if (Array.isArray(customFields)) {
    normalized.customFields = customFields.map((field) => {
      if (!field || typeof field !== "object") return field;
      const record = field as JsonObject;
      return {
        ...record,
        id:
          typeof record.id === "string" && record.id.trim()
            ? record.id
            : createEntryId()
      };
    });
  }
  return normalized;
};

const withIds = <T extends Record<string, unknown>>(items: T[] | undefined) =>
  items?.map((item) => ({
    ...item,
    id:
      typeof item.id === "string" && item.id.trim() ? item.id : createEntryId()
  }));

const applyPatch = (current: ResumeData, patch: JsonObject): ResumeData => {
  const next = structuredClone(current);

  for (const key of [
    "title",
    "versionName",
    "targetRole",
    "jobDescription",
    "templateId",
    "skillContent",
    "selfEvaluationContent"
  ] as const) {
    if (patch[key] !== undefined) {
      (next as unknown as JsonObject)[key] = patch[key];
    }
  }

  if (patch.basic && typeof patch.basic === "object") {
    const basicPatch = normalizeBasicPatch(patch.basic as JsonObject);
    next.basic = { ...next.basic, ...(basicPatch as Partial<typeof next.basic>) };
    // Media and presentation fields are never writable through the agent API.
    next.basic.photo = current.basic.photo;
    next.basic.photoConfig = current.basic.photoConfig;
  }

  if (patch.education !== undefined) {
    next.education = withIds(
      patch.education as Array<Record<string, unknown>>
    ) as unknown as typeof next.education;
  }
  if (patch.experience !== undefined) {
    next.experience = withIds(
      patch.experience as Array<Record<string, unknown>>
    ) as unknown as typeof next.experience;
  }
  if (patch.projects !== undefined) {
    next.projects = withIds(
      patch.projects as Array<Record<string, unknown>>
    ) as unknown as typeof next.projects;
  }
  if (patch.customData !== undefined) {
    const customData: typeof next.customData = {};
    for (const [sectionId, items] of Object.entries(
      patch.customData as Record<string, Array<Record<string, unknown>>>
    )) {
      customData[sectionId] = withIds(items) as unknown as (typeof next.customData)[string];
    }
    next.customData = customData;
  }
  if (patch.menuSections !== undefined) {
    next.menuSections = withIds(
      patch.menuSections as Array<Record<string, unknown>>
    ) as unknown as typeof next.menuSections;
  }
  if (patch.globalSettings && typeof patch.globalSettings === "object") {
    next.globalSettings = {
      ...next.globalSettings,
      ...(patch.globalSettings as typeof next.globalSettings)
    };
  }

  return next;
};

export class ResumeService {
  constructor(readonly repository: ResumeRepository) {}

  async listResumes() {
    const { items, issues } = await this.repository.summaries();
    return {
      resumes: items,
      issues,
      dataDir: this.repository.dataDir
    };
  }

  listTemplates() {
    return { templates: TemplateCatalog };
  }

  async getResume(id: string) {
    const resume = await this.repository.get(id);
    return sanitizeResume(resume);
  }

  async createResume(input: {
    title: string;
    locale?: "zh" | "en";
    templateId?: string;
    targetRole?: string;
    jobDescription?: string;
    basic?: JsonObject;
  }) {
    const templateId = input.templateId ?? "classic";
    if (!isKnownTemplate(templateId)) {
      throw new Error(`Unknown template "${templateId}". Use list_templates first.`);
    }
    const basic = input.basic ? normalizeBasicPatch(input.basic) : {};
    const resume = createBlankResume({
      title: input.title,
      locale: input.locale ?? "zh",
      templateId,
      basic: basic as Partial<ResumeData["basic"]>
    });
    resume.targetRole = input.targetRole?.trim() || undefined;
    resume.jobDescription = input.jobDescription?.trim() || undefined;
    const validation = validateResume(resume);
    if (!validation.valid) {
      throw new ResumeValidationError(
        validation.errors.map((issue) => ({
          path: issue.path,
          message: issue.message,
          code: issue.code
        }))
      );
    }
    return this.repository.create(resume);
  }

  /**
   * Imports a native Magic Resume JSON export. The import always gets a fresh
   * UUID and revision 0 so it cannot overwrite an existing local resume.
   * Text, layout and embedded media are all preserved on disk; media is
   * omitted from the tool response.
   */
  async importResumeJson(input: {
    content: unknown;
    title?: string;
    locale?: "zh" | "en";
  }) {
    const source = parseImportedResumeJson(input.content);
    const resume = normalizeImportedResume(source, {
      title: input.title,
      locale: input.locale
    });
    const created = await this.repository.create(resume);
    return {
      ok: true,
      resume: sanitizeResume(created),
      sourceDocumentId:
        typeof source.id === "string" && source.id.trim()
          ? source.id
          : undefined,
      mediaPreserved: {
        photo: Boolean(created.basic.photo),
        certificates: created.certificates.filter((item) => Boolean(item.url))
          .length
      },
      nextStep:
        "Use create_resume_variant with the new resume ID to create a job-specific version that keeps the profile photo, certificates and layout, then tailor text with update_resume."
    };
  }

  /**
   * Duplicates a stored resume into a new document for a specific job. The
   * clone keeps the candidate's personal facts, profile photo, certificates,
   * custom sections and layout; the source document is never modified.
   * Media is preserved on disk but omitted from the tool response.
   */
  async createResumeVariant(input: {
    sourceResumeId: string;
    title?: string;
    targetRole?: string;
    jobDescription?: string;
    versionName?: string;
  }) {
    const source = await this.repository.get(input.sourceResumeId);
    const clone = structuredClone(source);
    const now = new Date().toISOString();
    const role = input.targetRole?.trim() || source.targetRole || "";
    const versionName = input.versionName?.trim() || role || "";

    clone.id = randomUUID();
    clone.schemaVersion = CURRENT_SCHEMA_VERSION;
    clone.revision = 0;
    clone.createdAt = now;
    clone.updatedAt = now;
    clone.sourceResumeId = source.id;
    clone.title =
      input.title?.trim() ||
      [source.title?.trim() || "Resume", role || versionName || "Variant"].join(
        " · "
      );
    if (versionName) clone.versionName = versionName;
    if (role) clone.targetRole = role;
    // A previous application's JD must not leak into the new variant. Pass
    // the new JD explicitly; otherwise start with an empty one.
    clone.jobDescription = input.jobDescription?.trim() || undefined;
    clone.analysisHistory = [];

    const created = await this.repository.create(clone);
    return {
      ok: true,
      sourceResumeId: source.id,
      resume: sanitizeResume(created),
      mediaPreserved: {
        photo: Boolean(created.basic.photo),
        certificates: created.certificates.filter((item) => Boolean(item.url))
          .length
      },
      nextStep:
        "Use update_resume on the new resume ID with the revision above to tailor experience, projects and skills to the job. Write only verified facts."
    };
  }

  async updateResume(
    id: string,
    expectedRevision: number,
    patch: JsonObject
  ) {
    const current = await this.repository.get(id);
    const currentRevision = current.revision ?? 0;
    if (currentRevision !== expectedRevision) {
      throw new RevisionConflictError(currentRevision, current.updatedAt);
    }

    const next = applyPatch(current, patch);
    const validation = validateResume(next);
    if (!validation.valid) {
      throw new ResumeValidationError(
        validation.errors.map((issue) => ({
          path: issue.path,
          message: issue.message,
          code: issue.code
        }))
      );
    }
    return this.repository.save(next, expectedRevision);
  }

  async validateResume(id: string) {
    const resume = await this.repository.get(id);
    return {
      id,
      revision: resume.revision ?? 0,
      ...validateResume(resume)
    };
  }

  async exportResume(id: string, format: "json" | "markdown") {
    return this.repository.exportResume(id, format);
  }

  /**
   * Persists an AI-generated application kit (greeting, follow-up and match
   * summary supplied by the connected Agent) as portable JSON. The same file
   * can be imported in Magic Resume's Applications page. This server never
   * calls a model; it only validates and stores verified Agent output.
   */
  async exportJobApplicationKit(input: {
    company: string;
    position: string;
    jobDescription?: string;
    jobUrl?: string;
    source?: string;
    greeting?: string;
    followUp?: string;
    selfIntroduction?: string;
    matchScore?: number;
    matchVerdict?: "strong" | "possible" | "weak";
    strengths?: string[];
    gaps?: string[];
    resumeId?: string;
    notes?: string;
  }) {
    let resumeTitle: string | undefined;
    if (input.resumeId) {
      resumeTitle = (await this.repository.get(input.resumeId)).title;
    }
    const kit = parseJobKit({
      kind: JOB_KIT_KIND,
      schemaVersion: JOB_KIT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      ...input,
      jobDescription: input.jobDescription ?? ""
    });
    const dir = join(this.repository.exportsDir, "job-kits");
    await mkdir(dir, { recursive: true });
    const slug =
      `${kit.company}-${kit.position}`
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60) || "job";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filePath = join(dir, `${stamp}-${slug}-${randomUUID().slice(0, 8)}.json`);
    await writeFile(filePath, `${JSON.stringify(kit, null, 2)}\n`, "utf8");
    return {
      ok: true,
      path: filePath,
      kit,
      ...(resumeTitle ? { resumeTitle } : {}),
      nextStep:
        "Import this JSON in Magic Resume's Applications page via 'Import job kit' to add it to the local tracking board. The linked resume is kept only when a resume with the same ID exists there."
    };
  }
}

export { sanitizeResume, applyPatch };
