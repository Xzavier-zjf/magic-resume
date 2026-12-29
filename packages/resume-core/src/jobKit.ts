import { z } from "zod";
import type { JobMatchVerdict } from "./types";

export const JOB_KIT_KIND = "magic-resume-job-kit";
export const JOB_KIT_SCHEMA_VERSION = 1;
export const JOB_MATCH_VERDICTS: JobMatchVerdict[] = [
  "strong",
  "possible",
  "weak"
];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

/**
 * Portable job-application package shared by the app and MCP. It carries the
 * job context plus AI-generated outreach/assessment text, and optionally links
 * to a local resume by ID. It never contains resume media or API keys.
 */
export const JobKitSchema = z
  .object({
    kind: z.literal(JOB_KIT_KIND),
    schemaVersion: z.number().int().positive().default(JOB_KIT_SCHEMA_VERSION),
    generatedAt: z.string().optional(),
    company: z.string().trim().min(1).max(200),
    position: z.string().trim().min(1).max(200),
    jobDescription: z.string().trim().max(30_000).default(""),
    jobUrl: optionalText(2_000),
    source: optionalText(200),
    greeting: optionalText(4_000),
    followUp: optionalText(4_000),
    selfIntroduction: optionalText(4_000),
    matchScore: z.number().int().min(0).max(100).optional(),
    matchVerdict: z.enum(["strong", "possible", "weak"]).optional(),
    strengths: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    gaps: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
    resumeId: optionalText(128),
    notes: optionalText(4_000)
  })
  .strict();

export type JobKit = z.infer<typeof JobKitSchema>;

export const parseJobKit = (input: unknown): JobKit => {
  let parsed = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input.replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("Job kit content is not valid JSON.");
    }
  }
  const result = JobKitSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid job kit: ${result.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join(".") || "/"}: ${issue.message}`)
        .join("; ")}`
    );
  }
  return result.data;
};
