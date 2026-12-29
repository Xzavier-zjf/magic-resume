import { generateUUID } from "@/utils/uuid";
import {
  blankResumeState,
  initialResumeState
} from "@/config/initialResumeData";
import { DEFAULT_TEMPLATES } from "@/components/templates/registry";
import {
  CURRENT_SCHEMA_VERSION,
  ResumeDataSchema
} from "@magic-resume/core/schema";
import type { ResumeData } from "@/types/resume";

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export const toString = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const toStringArray = (value: unknown) => {
  if (Array.isArray(value)) {
    return value
      .map((item) => toString(item))
      .filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter(Boolean);
  }

  return [] as string[];
};

export const toListHtml = (value: unknown) => {
  const items = toStringArray(value);
  if (items.length === 0) return "";
  return `<ul>${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("")}</ul>`;
};

export const extractJsonContent = (content: string) => {
  const direct = content.trim();
  try {
    return JSON.parse(direct);
  } catch (error) { }

  const fencedMatch = direct.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    try {
      return JSON.parse(fencedMatch[1].trim());
    } catch (error) { }
  }

  const objectMatch = direct.match(/\{[\s\S]*\}/);
  if (objectMatch?.[0]) {
    try {
      return JSON.parse(objectMatch[0]);
    } catch (error) { }
  }

  throw new Error("Invalid AI JSON content");
};

export const isSafeLocalImageDataUrl = (value: unknown): value is string =>
  typeof value === "string" &&
  /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value) &&
  value.length > 32;

export interface PdfRenderedPage {
  dataUrl: string;
  width: number;
  height: number;
}

export type AvatarCropResolution =
  | { kind: "none" }
  | { kind: "invalid"; reason: string }
  | {
      kind: "crop";
      pageIndex: number;
      sx: number;
      sy: number;
      sWidth: number;
      sHeight: number;
    };

const asFiniteNumber = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export const resolveAvatarCrop = (
  box: unknown,
  pages: ReadonlyArray<Pick<PdfRenderedPage, "width" | "height">>
): AvatarCropResolution => {
  if (!box || typeof box !== "object") return { kind: "none" };
  const candidate = box as Record<string, unknown>;
  if (candidate.present !== true) return { kind: "none" };

  const pageNumber =
    candidate.page === undefined ? 1 : asFiniteNumber(candidate.page);
  if (
    pageNumber === null ||
    !Number.isInteger(pageNumber) ||
    pageNumber < 1 ||
    pageNumber > pages.length
  ) {
    return { kind: "invalid", reason: "Avatar page is outside the rendered PDF pages." };
  }
  const pageIndex = pageNumber - 1;
  const page = pages[pageIndex];
  if (!page || page.width <= 0 || page.height <= 0) {
    return { kind: "invalid", reason: "Avatar page has invalid dimensions." };
  }

  const x = asFiniteNumber(candidate.x);
  const y = asFiniteNumber(candidate.y);
  const width = asFiniteNumber(candidate.width);
  const height = asFiniteNumber(candidate.height);
  if (
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    x < 0 ||
    y < 0 ||
    x >= 1 ||
    y >= 1 ||
    width <= 0 ||
    height <= 0
  ) {
    return { kind: "invalid", reason: "Avatar coordinates are invalid." };
  }

  const right = Math.min(1, x + width);
  const bottom = Math.min(1, y + height);
  if (right <= x || bottom <= y) {
    return { kind: "invalid", reason: "Avatar box does not intersect the page." };
  }

  const sx = Math.max(0, Math.min(page.width - 1, Math.floor(x * page.width)));
  const sy = Math.max(0, Math.min(page.height - 1, Math.floor(y * page.height)));
  const sWidth = Math.max(
    0,
    Math.min(page.width - sx, Math.round((right - x) * page.width))
  );
  const sHeight = Math.max(
    0,
    Math.min(page.height - sy, Math.round((bottom - y) * page.height))
  );
  if (sWidth < 8 || sHeight < 8) {
    return { kind: "invalid", reason: "Avatar crop is too small." };
  }

  return { kind: "crop", pageIndex, sx, sy, sWidth, sHeight };
};

const loadImageElement = (src: string) =>
  new Promise<HTMLImageElement>((resolveImage, rejectImage) => {
    const image = new Image();
    image.onload = () => resolveImage(image);
    image.onerror = () => rejectImage(new Error("Unable to decode the rendered PDF page."));
    image.src = src;
  });

export const cropAvatarFromPages = async (
  box: unknown,
  pages: ReadonlyArray<PdfRenderedPage>
): Promise<string | null> => {
  const resolution = resolveAvatarCrop(box, pages);
  if (resolution.kind === "none") return null;
  if (resolution.kind === "invalid") {
    throw new Error(
      `The model reported a profile photo but its position was invalid: ${resolution.reason}`
    );
  }

  const page = pages[resolution.pageIndex];
  const image = await loadImageElement(page.dataUrl);
  const scaleX = image.naturalWidth / page.width;
  const scaleY = image.naturalHeight / page.height;
  const canvas = document.createElement("canvas");
  const maxDimension = 512;
  const cropScale = Math.min(
    1,
    maxDimension / Math.max(resolution.sWidth, resolution.sHeight)
  );
  canvas.width = Math.max(1, Math.round(resolution.sWidth * cropScale));
  canvas.height = Math.max(1, Math.round(resolution.sHeight * cropScale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create an avatar canvas.");

  context.drawImage(
    image,
    resolution.sx * scaleX,
    resolution.sy * scaleY,
    resolution.sWidth * scaleX,
    resolution.sHeight * scaleY,
    0,
    0,
    canvas.width,
    canvas.height
  );
  const photo = canvas.toDataURL("image/jpeg", 0.92);
  canvas.width = 0;
  canvas.height = 0;
  if (!isSafeLocalImageDataUrl(photo)) {
    throw new Error("Avatar crop did not produce a valid image.");
  }
  return photo;
};

export const createResumeFromJsonImport = (
  config: unknown,
  nowIso: string = new Date().toISOString()
): ResumeData => {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("Resume JSON must contain an object.");
  }
  const imported = config as Record<string, unknown>;
  const importedBasic =
    imported.basic && typeof imported.basic === "object" && !Array.isArray(imported.basic)
      ? (imported.basic as Record<string, unknown>)
      : {};
  const defaults = structuredClone(blankResumeState);
  const candidate = {
    ...defaults,
    ...imported,
    id: generateUUID(),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    templateId:
      imported.templateId ??
      DEFAULT_TEMPLATES[0]?.id ??
      "classic",
    basic: {
      ...structuredClone(blankResumeState.basic),
      ...importedBasic,
      icons: {
        ...structuredClone(blankResumeState.basic.icons),
        ...(importedBasic.icons &&
        typeof importedBasic.icons === "object" &&
        !Array.isArray(importedBasic.icons)
          ? (importedBasic.icons as Record<string, string>)
          : {})
      },
      photoConfig: {
        ...structuredClone(blankResumeState.basic.photoConfig),
        ...(importedBasic.photoConfig &&
        typeof importedBasic.photoConfig === "object" &&
        !Array.isArray(importedBasic.photoConfig)
          ? (importedBasic.photoConfig as Record<string, unknown>)
          : {})
      },
      customFields: Array.isArray(importedBasic.customFields)
        ? importedBasic.customFields
        : structuredClone(blankResumeState.basic.customFields)
    }
  };
  const parsed = ResumeDataSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Invalid resume JSON at ${issue?.path.join(".") || "root"}: ${issue?.message || "unknown schema error"}`
    );
  }
  return parsed.data as ResumeData;
};

export const createResumeFromAIResult = (result: any, fileName: string) => {
  const now = new Date().toISOString();
  const id = generateUUID();

  const education = Array.isArray(result?.education) ? result.education : [];
  const experience = Array.isArray(result?.experience) ? result.experience : [];
  const projects = Array.isArray(result?.projects) ? result.projects : [];

  const skillSource = result?.skillContent ?? result?.skills;
  const skillContent = toListHtml(skillSource);
  const selfEvaluationSource =
    result?.selfEvaluationContent ?? result?.selfEvaluation ?? result?.summary;
  const selfEvaluationContent = toListHtml(selfEvaluationSource);

  return {
    ...initialResumeState,
    id,
    title: toString(result?.title) || fileName || `Imported Resume ${id.slice(0, 6)}`,
    createdAt: now,
    updatedAt: now,
    templateId: DEFAULT_TEMPLATES[0]?.id,
    basic: {
      ...initialResumeState.basic,
      name: toString(result?.basic?.name),
      title: toString(result?.basic?.title),
      email: toString(result?.basic?.email),
      phone: toString(result?.basic?.phone),
      location: toString(result?.basic?.location),
      employementStatus: toString(result?.basic?.employementStatus),
      birthDate: toString(result?.basic?.birthDate),
      customFields: [],
      photo: isSafeLocalImageDataUrl(result?.basic?.photo)
        ? result.basic.photo
        : "",
      githubKey: "",
      githubUseName: "",
      githubContributionsVisible: false,
    },
    education: education
      .map((item: any) => ({
        id: generateUUID(),
        school: toString(item?.school),
        major: toString(item?.major),
        degree: toString(item?.degree),
        startDate: toString(item?.startDate),
        endDate: toString(item?.endDate),
        gpa: toString(item?.gpa),
        description: toListHtml(item?.description),
        visible: true,
      }))
      .filter((item: any) => item.school || item.major || item.degree),
    experience: experience
      .map((item: any) => ({
        id: generateUUID(),
        company: toString(item?.company),
        position: toString(item?.position),
        date: toString(item?.date),
        details: toListHtml(item?.details || item?.description),
        visible: true,
      }))
      .filter((item: any) => item.company || item.position || item.date || item.details),
    projects: projects
      .map((item: any) => ({
        id: generateUUID(),
        name: toString(item?.name),
        role: toString(item?.role),
        date: toString(item?.date),
        description: toListHtml(item?.description || item?.details),
        link: toString(item?.link),
        linkLabel: toString(
          item?.linkLabel ??
            item?.linkText ??
            item?.displayText ??
            item?.linkDisplayText
        ),
        visible: true,
      }))
      .filter((item: any) => item.name || item.role || item.date || item.description),
    skillContent,
    selfEvaluationContent,
    customData: {},
  };
};

/**
 * Converts a stored resume into a text-only factual context for the model.
 * Photos, certificates and other binary media never leave the device here.
 */
export const createResumeAIContext = (resume: ResumeData) => ({
  title: resume.title,
  targetRole: resume.targetRole,
  basic: {
    name: resume.basic.name,
    title: resume.basic.title,
    email: resume.basic.email,
    phone: resume.basic.phone,
    location: resume.basic.location,
    employementStatus: resume.basic.employementStatus,
    birthDate: resume.basic.birthDate,
    customFields: (resume.basic.customFields || [])
      .filter((field) => field.visible !== false)
      .map((field) => ({ label: field.label, value: field.value }))
  },
  education: (resume.education || []).filter((item) => item.visible !== false),
  experience: (resume.experience || []).filter((item) => item.visible !== false),
  projects: (resume.projects || []).filter((item) => item.visible !== false),
  skills: resume.skillContent,
  selfEvaluation: resume.selfEvaluationContent,
  customSections: Object.fromEntries(
    Object.entries(resume.customData || {}).map(([key, items]) => [
      key,
      (items || []).filter((item) => item.visible !== false)
    ])
  )
});

/**
 * Builds a new tailored resume variant. Personal identity, media and layout
 * are preserved from the selected base resume; only textual content is
 * replaced by the model's fact-grounded result.
 */
export const createTailoredResumeFromAIResult = (
  baseResume: ResumeData | null | undefined,
  result: any,
  meta: {
    company?: string;
    targetRole: string;
    jobDescription: string;
    nowIso?: string;
  }
): ResumeData => {
  const generated = createResumeFromAIResult(result, "");
  const base = baseResume
    ? structuredClone(baseResume)
    : structuredClone(blankResumeState);
  const nowIso = meta.nowIso ?? generated.createdAt;
  const titleParts = [meta.company?.trim(), meta.targetRole.trim()].filter(Boolean);
  const generatedBasic = generated.basic;
  const baseBasic = base.basic;
  const candidate = {
    ...base,
    id: generated.id,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 0,
    title: titleParts.join(" · ") || generated.title || "定制简历",
    versionName: meta.targetRole.trim(),
    targetRole: meta.targetRole.trim(),
    jobDescription: meta.jobDescription.trim(),
    sourceResumeId: baseResume?.id,
    analysisHistory: [],
    createdAt: nowIso,
    updatedAt: nowIso,
    templateId: baseResume?.templateId ?? generated.templateId ?? "classic",
    basic: {
      ...generatedBasic,
      // Keep the base resume's verified identity and contact details.
      ...(baseResume?.basic ?? {}),
      // The positioning headline follows the target role, but only when the
      // base resume exists or the model actually inferred one from notes.
      title:
        generatedBasic.title ||
        meta.targetRole.trim() ||
        baseBasic.title ||
        "",
      photo: baseResume?.basic.photo ?? "",
      photoConfig: baseResume?.basic.photoConfig ?? generatedBasic.photoConfig,
      customFields: (baseResume?.basic.customFields ?? []) as typeof generatedBasic.customFields
    },
    education: Array.isArray(result?.education)
      ? generated.education
      : base.education ?? [],
    experience: Array.isArray(result?.experience)
      ? generated.experience
      : base.experience ?? [],
    projects: Array.isArray(result?.projects)
      ? generated.projects
      : base.projects ?? [],
    certificates: baseResume?.certificates ?? [],
    customData: baseResume?.customData ?? {},
    skillContent: generated.skillContent || base.skillContent || "",
    selfEvaluationContent:
      generated.selfEvaluationContent || base.selfEvaluationContent || "",
    menuSections:
      baseResume?.menuSections?.length
        ? base.menuSections
        : generated.menuSections,
    activeSection: "basic",
    draggingProjectId: null,
    globalSettings: baseResume?.globalSettings ?? generated.globalSettings
  };
  const parsed = ResumeDataSchema.safeParse(candidate);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Unable to build tailored resume at ${issue?.path.join(".") || "root"}: ${issue?.message || "schema error"}`
    );
  }
  return parsed.data as ResumeData;
};
