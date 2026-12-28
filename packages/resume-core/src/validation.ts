import { ResumeDataSchema } from "./schema";
import type { ResumeData } from "./types";
import { isKnownTemplate } from "./factory";
import { ResumeValidationError } from "./errors";

export type ValidationSeverity = "error" | "warning" | "info";

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
  severity: ValidationSeverity;
}

export interface ResumeValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  info: ValidationIssue[];
  issues: ValidationIssue[];
}

type ResumeLike = Record<string, unknown>;

const parseMonth = (value: unknown) => {
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(\d{4})(?:[-./](\d{1,2}))?/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = match[2] ? Number(match[2]) : 1;
  if (month < 1 || month > 12) return null;
  return year * 12 + (month - 1);
};

const pushIssue = (
  issues: ValidationIssue[],
  severity: ValidationSeverity,
  code: string,
  path: string,
  message: string
) => {
  issues.push({ severity, code, path, message });
};

export const validateResume = (input: unknown): ResumeValidationResult => {
  const issues: ValidationIssue[] = [];
  const parsed = ResumeDataSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      pushIssue(
        issues,
        "error",
        "SCHEMA",
        issue.path.join("."),
        issue.message
      );
    }
  }

  if (!input || typeof input !== "object") {
    return finish(issues);
  }

  const resume = input as ResumeLike;
  if (typeof resume.title !== "string" || !resume.title.trim()) {
    pushIssue(issues, "error", "MISSING_TITLE", "title", "Title is required.");
  }
  if (
    typeof resume.templateId === "string" &&
    resume.templateId &&
    !isKnownTemplate(resume.templateId)
  ) {
    pushIssue(
      issues,
      "error",
      "UNKNOWN_TEMPLATE",
      "templateId",
      `Unknown template "${resume.templateId}".`
    );
  }

  const checkDuplicateIds = (
    collection: unknown,
    path: string,
    label: string
  ) => {
    if (!Array.isArray(collection)) return;
    const seen = new Set<string>();
    collection.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const id = (item as { id?: unknown }).id;
      if (typeof id !== "string" || !id.trim()) {
        pushIssue(
          issues,
          "error",
          "MISSING_ITEM_ID",
          `${path}.${index}.id`,
          `${label} item is missing an id.`
        );
        return;
      }
      if (seen.has(id)) {
        pushIssue(
          issues,
          "error",
          "DUPLICATE_ITEM_ID",
          `${path}.${index}.id`,
          `Duplicate ${label} id "${id}".`
        );
      }
      seen.add(id);
    });
  };

  checkDuplicateIds(resume.education, "education", "education");
  checkDuplicateIds(resume.experience, "experience", "experience");
  checkDuplicateIds(resume.projects, "projects", "project");
  checkDuplicateIds(resume.certificates, "certificates", "certificate");
  checkDuplicateIds(resume.menuSections, "menuSections", "menu section");

  if (Array.isArray(resume.education)) {
    resume.education.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const education = item as Record<string, unknown>;
      for (const [key, label] of [
        ["school", "School"],
        ["major", "Major"]
      ] as const) {
        if (typeof education[key] !== "string" || !(education[key] as string).trim()) {
          pushIssue(
            issues,
            "error",
            "MISSING_FIELD",
            `education.${index}.${key}`,
            `${label} is required for an education entry.`
          );
        }
      }
      const start = parseMonth(education.startDate);
      const end = parseMonth(education.endDate);
      if (start !== null && end !== null && start > end) {
        pushIssue(
          issues,
          "error",
          "INVALID_DATE_RANGE",
          `education.${index}`,
          "Education start date is later than end date."
        );
      }
    });
  }

  if (Array.isArray(resume.experience)) {
    resume.experience.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const experience = item as Record<string, unknown>;
      for (const [key, label] of [
        ["company", "Company"],
        ["position", "Position"]
      ] as const) {
        if (
          typeof experience[key] !== "string" ||
          !(experience[key] as string).trim()
        ) {
          pushIssue(
            issues,
            "error",
            "MISSING_FIELD",
            `experience.${index}.${key}`,
            `${label} is required for an experience entry.`
          );
        }
      }
      if (typeof experience.details !== "string" || !experience.details.trim()) {
        pushIssue(
          issues,
          "warning",
          "EMPTY_DETAILS",
          `experience.${index}.details`,
          "Experience details are empty."
        );
      }
    });
  }

  if (Array.isArray(resume.projects)) {
    resume.projects.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const project = item as Record<string, unknown>;
      if (typeof project.name !== "string" || !project.name.trim()) {
        pushIssue(
          issues,
          "error",
          "MISSING_FIELD",
          `projects.${index}.name`,
          "Project name is required."
        );
      }
      if (typeof project.description !== "string" || !project.description.trim()) {
        pushIssue(
          issues,
          "warning",
          "EMPTY_DESCRIPTION",
          `projects.${index}.description`,
          "Project description is empty."
        );
      }
    });
  }

  if (resume.basic && typeof resume.basic === "object") {
    const basic = resume.basic as Record<string, unknown>;
    if (typeof basic.name !== "string" || !basic.name.trim()) {
      pushIssue(
        issues,
        "warning",
        "MISSING_NAME",
        "basic.name",
        "The resume does not have a name yet."
      );
    }
    if (typeof basic.email !== "string" || !basic.email.trim()) {
      pushIssue(
        issues,
        "info",
        "MISSING_EMAIL",
        "basic.email",
        "No email address has been added."
      );
    }
  }

  if (Array.isArray(resume.education)) {
    resume.education.forEach((item, index) => {
      const education = item as Record<string, unknown>;
      if (
        education.visible !== false &&
        typeof education.description === "string" &&
        education.description.trim()
      ) {
        // Content is present; no issue. This branch intentionally left as a
        // no-op so the validation rules stay easy to extend.
      } else if (education.visible !== false) {
        pushIssue(
          issues,
          "info",
          "EMPTY_DESCRIPTION",
          `education.${index}.description`,
          "Education description is empty."
        );
      }
    });
  }

  return finish(issues);
};

const finish = (issues: ValidationIssue[]): ResumeValidationResult => {
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  const info = issues.filter((issue) => issue.severity === "info");
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    info,
    issues
  };
};

export const assertValidResume = (
  input: unknown
): asserts input is ResumeData => {
  const result = validateResume(input);
  if (!result.valid) {
    throw new ResumeValidationError(
      result.errors.map((issue) => ({
        path: issue.path,
        message: issue.message,
        code: issue.code
      }))
    );
  }
};
