export type RepositoryErrorCode =
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "REVISION_CONFLICT"
  | "INVALID_RESUME"
  | "INVALID_ID"
  | "INVALID_INPUT"
  | "LOCK_TIMEOUT"
  | "IO_ERROR";

export class RepositoryError extends Error {
  readonly code: RepositoryErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    code: RepositoryErrorCode,
    message: string,
    details?: Record<string, unknown>,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "RepositoryError";
    this.code = code;
    this.details = details;
  }
}

export class RevisionConflictError extends RepositoryError {
  readonly currentRevision: number;
  readonly currentUpdatedAt: string;

  constructor(
    currentRevision: number,
    currentUpdatedAt: string,
    message = "The resume was changed by another process. Read the latest version and try again."
  ) {
    super("REVISION_CONFLICT", message, {
      currentRevision,
      currentUpdatedAt
    });
    this.name = "RevisionConflictError";
    this.currentRevision = currentRevision;
    this.currentUpdatedAt = currentUpdatedAt;
  }
}

export class ResumeValidationError extends RepositoryError {
  readonly issues: Array<{ path: string; message: string; code?: string }>;

  constructor(issues: Array<{ path: string; message: string; code?: string }>) {
    super(
      "INVALID_RESUME",
      `Resume validation failed: ${issues
        .slice(0, 5)
        .map((issue) => `${issue.path || "/"}: ${issue.message}`)
        .join("; ")}`,
      { issues }
    );
    this.name = "ResumeValidationError";
    this.issues = issues;
  }
}
