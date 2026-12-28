import {
  ResumeRepository,
  ResumeValidationError,
  RevisionConflictError,
  TemplateCatalog,
  createBlankResume,
  createEntryId,
  isKnownTemplate,
  validateResume,
  type ResumeData
} from "@magic-resume/core";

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
}

export { sanitizeResume, applyPatch };
