export const MAX_JOB_IMAGES = 3;
export const MAX_JOB_FIELD_CHARS = 200;
export const MAX_JD_CHARS = 30_000;
export const MAX_NOTES_CHARS = 20_000;
export const MAX_JOB_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_JOB_IMPORT_BODY_CHARS = 12_000_000;
export const MAX_GENERATE_BODY_CHARS = 2_000_000;

export type JobFieldKey = "company" | "targetRole" | "jobDescription";

export interface JobDescriptionExtraction {
  company: string;
  targetRole: string;
  jobDescription: string;
}

export type JobFieldValues = JobDescriptionExtraction;

export type JobImageValidationErrorCode =
  | "NO_IMAGES"
  | "TOO_MANY_IMAGES"
  | "INVALID_IMAGE"
  | "IMAGE_TOO_LARGE"
  | "TOTAL_TOO_LARGE";

const asText = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "string" ? item : ""))
      .filter(Boolean)
      .join("\n");
  }
  return "";
};

export const normalizeJobSingleLine = (
  value: unknown,
  maxLength = MAX_JOB_FIELD_CHARS
) => asText(value).replace(/\s+/g, " ").trim().slice(0, maxLength);

export const normalizeJobLongText = (
  value: unknown,
  maxLength = MAX_JD_CHARS
) =>
  asText(value)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLength);

/**
 * Accepts the model's JSON (including a few common field aliases) and returns
 * only the three trimmed fields the app knows how to fill.
 */
export const normalizeJobDescriptionResult = (
  input: unknown
): JobDescriptionExtraction => {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    company: normalizeJobSingleLine(record.company ?? record.companyName),
    targetRole: normalizeJobSingleLine(
      record.targetRole ??
        record.jobTitle ??
        record.position ??
        record.title
    ),
    jobDescription: normalizeJobLongText(
      record.jobDescription ??
        record.jd ??
        record.description ??
        record.requirements
    ),
  };
};

export const hasJobDescriptionExtraction = (
  result: JobDescriptionExtraction
) =>
  Boolean(
    result.company || result.targetRole || result.jobDescription
  );

export const validateJobImportImages = (
  value: unknown
):
  | { ok: true; images: string[] }
  | { ok: false; code: JobImageValidationErrorCode } => {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, code: "NO_IMAGES" };
  }
  if (value.length > MAX_JOB_IMAGES) {
    return { ok: false, code: "TOO_MANY_IMAGES" };
  }

  let totalChars = 0;
  const images: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      return { ok: false, code: "INVALID_IMAGE" };
    }
    const matched = item.match(
      /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/
    );
    if (!matched?.[2]) {
      return { ok: false, code: "INVALID_IMAGE" };
    }
    const base64 = matched[2];
    const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
    const decodedBytes = Math.floor((base64.length * 3) / 4) - padding;
    if (decodedBytes <= 0) {
      return { ok: false, code: "INVALID_IMAGE" };
    }
    if (decodedBytes > MAX_JOB_IMAGE_BYTES) {
      return { ok: false, code: "IMAGE_TOO_LARGE" };
    }
    totalChars += item.length;
    if (totalChars > MAX_JOB_IMPORT_BODY_CHARS) {
      return { ok: false, code: "TOTAL_TOO_LARGE" };
    }
    images.push(item);
  }
  return { ok: true, images };
};

export interface MergeRecognizedJobResult {
  values: JobFieldValues;
  applied: JobFieldKey[];
  conflicts: JobFieldKey[];
}

/**
 * Fills empty fields from the recognized result. Existing non-empty fields
 * are never overwritten unless mode is "replace".
 */
export const mergeRecognizedJobFields = (
  current: JobFieldValues,
  recognized: JobDescriptionExtraction,
  fields: JobFieldKey[] = ["company", "targetRole", "jobDescription"],
  mode: "fill-empty" | "replace" = "fill-empty"
): MergeRecognizedJobResult => {
  const values: JobFieldValues = { ...current };
  const applied: JobFieldKey[] = [];
  const conflicts: JobFieldKey[] = [];

  for (const field of fields) {
    const incoming = recognized[field];
    if (!incoming) continue;
    const existing = current[field].trim();
    if (!existing || mode === "replace") {
      values[field] = incoming;
      applied.push(field);
    } else if (existing !== incoming) {
      conflicts.push(field);
    }
  }

  return { values, applied, conflicts };
};
