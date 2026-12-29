import type { JobMatchVerdict } from "@magic-resume/core/types";

export interface JobMatchSummary {
  score: number;
  verdict: JobMatchVerdict;
  strengths: string[];
  gaps: string[];
}

export interface GeneratedJobKitExtras {
  match: JobMatchSummary | null;
  greeting: string;
  followUp: string;
  selfIntroduction: string;
}

const asText = (value: unknown, maxLength: number) =>
  typeof value === "string" ? value.trim().slice(0, maxLength) : "";

const asTextList = (value: unknown, maxItems = 8) => {
  const items = Array.isArray(value)
    ? value
    : typeof value === "string" && value.trim()
      ? [value]
      : [];
  return items
    .map((item) => (typeof item === "string" ? item.trim().slice(0, 500) : ""))
    .filter(Boolean)
    .slice(0, maxItems);
};

const asScore = (value: unknown) => {
  const numeric =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric)) return null;
  return Math.max(0, Math.min(100, Math.round(numeric)));
};

/**
 * Normalizes the optional AI extras returned by /api/resume-generate.
 * Older responses without these fields produce empty values and no match.
 */
export const normalizeGeneratedJobKit = (
  input: unknown
): GeneratedJobKitExtras => {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const rawMatch =
    record.match && typeof record.match === "object" && !Array.isArray(record.match)
      ? (record.match as Record<string, unknown>)
      : null;
  const score = asScore(rawMatch?.score ?? record.matchScore);
  let match: JobMatchSummary | null = null;
  if (score !== null) {
    const rawVerdict = rawMatch?.verdict ?? record.matchVerdict;
    const verdict: JobMatchVerdict =
      rawVerdict === "strong" || rawVerdict === "possible" || rawVerdict === "weak"
        ? rawVerdict
        : score >= 80
          ? "strong"
          : score >= 60
            ? "possible"
            : "weak";
    match = {
      score,
      verdict,
      strengths: asTextList(rawMatch?.strengths ?? record.strengths),
      gaps: asTextList(rawMatch?.gaps ?? record.gaps),
    };
  }
  return {
    match,
    greeting: asText(record.greeting, 2_000),
    followUp: asText(record.followUp, 2_000),
    selfIntroduction: asText(record.selfIntroduction, 3_000),
  };
};
