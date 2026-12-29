import { RepositoryError, ResumeValidationError } from "./errors";
import { createEntryId } from "./factory";
import {
  blankResumeState,
  blankResumeStateEn
} from "./initialResumeData";
import { CURRENT_SCHEMA_VERSION, ResumeDataSchema } from "./schema";
import type { ResumeData } from "./types";

export const MAX_IMPORTED_RESUME_JSON_CHARS = 12_000_000;

export interface ImportedResumeOptions {
  id?: string;
  title?: string;
  locale?: "zh" | "en";
  now?: Date;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/**
 * Accepts a native Magic Resume JSON export as either a JSON string or an
 * already-parsed object. This helper parses and performs only transport/shape
 * checks; schema normalization happens in normalizeImportedResume.
 */
export const parseImportedResumeJson = (
  content: unknown
): Record<string, unknown> => {
  let parsed: unknown = content;
  if (typeof content === "string") {
    const text = content.replace(/^\uFEFF/, "");
    if (text.length > MAX_IMPORTED_RESUME_JSON_CHARS) {
      throw new RepositoryError(
        "INVALID_INPUT",
        `Resume JSON is too large. The maximum is ${MAX_IMPORTED_RESUME_JSON_CHARS} characters.`
      );
    }
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new RepositoryError(
        "INVALID_INPUT",
        "Resume content is not valid JSON. Pass the native Magic Resume JSON export as a JSON string or object."
      );
    }
  } else if (isPlainObject(content)) {
    let serialized: string;
    try {
      serialized = JSON.stringify(content);
    } catch {
      throw new RepositoryError(
        "INVALID_INPUT",
        "Resume JSON could not be serialized."
      );
    }
    if (serialized.length > MAX_IMPORTED_RESUME_JSON_CHARS) {
      throw new RepositoryError(
        "INVALID_INPUT",
        `Resume JSON is too large. The maximum is ${MAX_IMPORTED_RESUME_JSON_CHARS} characters.`
      );
    }
  }
  if (!isPlainObject(parsed)) {
    throw new RepositoryError(
      "INVALID_INPUT",
      "Resume JSON must contain a top-level object."
    );
  }
  return parsed;
};

/**
 * Builds a fresh, independent local resume from a native JSON export. All
 * content is preserved (including base64 profile photo and certificate
 * images); identity, timestamps and revision are owned by the importer so an
 * import can never overwrite an existing resume.
 */
export const normalizeImportedResume = (
  content: unknown,
  options: ImportedResumeOptions = {}
): ResumeData => {
  const imported = parseImportedResumeJson(content);
  const importedBasic = isPlainObject(imported.basic) ? imported.basic : {};
  const defaults = structuredClone(
    options.locale === "en" ? blankResumeStateEn : blankResumeState
  );
  const nowIso = (options.now ?? new Date()).toISOString();
  const importedTitle =
    typeof imported.title === "string" ? imported.title.trim() : "";
  const importedIcons = isPlainObject(importedBasic.icons)
    ? (importedBasic.icons as Record<string, string>)
    : {};
  const importedPhotoConfig = isPlainObject(importedBasic.photoConfig)
    ? importedBasic.photoConfig
    : {};

  const candidate = {
    ...defaults,
    ...imported,
    id: options.id ?? createEntryId(),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 0,
    title:
      options.title?.trim() ||
      importedTitle ||
      (options.locale === "en" ? "Imported Resume" : "导入的简历"),
    templateId: imported.templateId ?? "classic",
    createdAt: nowIso,
    updatedAt: nowIso,
    basic: {
      ...defaults.basic,
      ...importedBasic,
      icons: { ...defaults.basic.icons, ...importedIcons },
      photoConfig: { ...defaults.basic.photoConfig, ...importedPhotoConfig },
      customFields: Array.isArray(importedBasic.customFields)
        ? importedBasic.customFields
        : structuredClone(defaults.basic.customFields)
    }
  };

  const parsed = ResumeDataSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ResumeValidationError(
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code
      }))
    );
  }
  return parsed.data as ResumeData;
};
