import { promises as fs, watch as watchFs, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { generateResumeMarkdown } from "./markdown";
import { CURRENT_SCHEMA_VERSION, ResumeDataSchema } from "./schema";
import type { ResumeData } from "./types";
import {
  RepositoryError,
  ResumeValidationError,
  RevisionConflictError
} from "./errors";

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const MAX_BACKUPS_PER_RESUME = 5;

export interface ResumeSummary {
  id: string;
  title: string;
  targetRole?: string;
  templateId?: string | null;
  revision: number;
  updatedAt: string;
  createdAt: string;
}

export interface RepositoryIssue {
  file: string;
  code: string;
  message: string;
}

export interface RepositoryListResult {
  resumes: ResumeData[];
  issues: RepositoryIssue[];
}

export interface RepositoryWatchEvent {
  type: "change" | "delete" | "error";
  id?: string;
  resume?: ResumeData;
  error?: string;
}

export type ResumeExportFormat = "json" | "markdown";

export interface ResumeRepositoryOptions {
  dataDir?: string;
  backupLimit?: number;
  lockTimeoutMs?: number;
  lockStaleMs?: number;
  now?: () => Date;
}

export const resolveDataDir = (
  override?: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
) => {
  const explicit = override || env.MAGIC_RESUME_DATA_DIR;
  if (explicit && explicit.trim()) return resolve(explicit.trim());

  if (platform === "win32") {
    const appData = env.APPDATA || join(homedir(), "AppData", "Roaming");
    return join(appData, "MagicResume", "data");
  }
  if (platform === "darwin") {
    return join(homedir(), "Library", "Application Support", "MagicResume", "data");
  }
  const configRoot = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(configRoot, "magic-resume", "data");
};

export const assertSafeResumeId = (id: string) => {
  if (typeof id !== "string" || !SAFE_ID.test(id)) {
    throw new RepositoryError(
      "INVALID_ID",
      "Resume id must contain only letters, numbers, hyphens and underscores."
    );
  }
  return id;
};

const sleep = (ms: number) =>
  new Promise<void>((resolveSleep) => setTimeout(resolveSleep, ms));

const errorCode = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code;

const toSummary = (resume: ResumeData): ResumeSummary => ({
  id: resume.id,
  title: resume.title,
  targetRole: resume.targetRole,
  templateId: resume.templateId,
  revision: resume.revision ?? 0,
  updatedAt: resume.updatedAt,
  createdAt: resume.createdAt
});

const sanitizeFileName = (value: string) => {
  const cleaned = value
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .slice(0, 80);
  return cleaned || "resume";
};

export class ResumeRepository {
  readonly dataDir: string;
  readonly resumesDir: string;
  readonly backupsDir: string;
  readonly exportsDir: string;
  readonly locksDir: string;
  private readonly backupLimit: number;
  private readonly lockTimeoutMs: number;
  private readonly lockStaleMs: number;
  private readonly now: () => Date;

  constructor(options: ResumeRepositoryOptions = {}) {
    this.dataDir = resolveDataDir(options.dataDir);
    this.resumesDir = join(this.dataDir, "resumes");
    this.backupsDir = join(this.dataDir, "backups");
    this.exportsDir = join(this.dataDir, "exports");
    this.locksDir = join(this.dataDir, ".locks");
    this.backupLimit = options.backupLimit ?? MAX_BACKUPS_PER_RESUME;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 8_000;
    this.lockStaleMs = options.lockStaleMs ?? 30_000;
    this.now = options.now ?? (() => new Date());
  }

  async ensureDirectories() {
    await Promise.all(
      [this.dataDir, this.resumesDir, this.backupsDir, this.exportsDir, this.locksDir].map(
        (dir) => fs.mkdir(dir, { recursive: true })
      )
    );
  }

  getResumePath(id: string) {
    assertSafeResumeId(id);
    const target = resolve(this.resumesDir, `${id}.json`);
    if (!target.startsWith(resolve(this.resumesDir) + sep)) {
      throw new RepositoryError("INVALID_ID", "Resume id resolves outside the data directory.");
    }
    return target;
  }

  private async readResumeFile(filePath: string): Promise<ResumeData> {
    let raw: string;
    try {
      raw = await fs.readFile(filePath, "utf8");
    } catch (error) {
      if (errorCode(error) === "ENOENT") {
        throw new RepositoryError("NOT_FOUND", "Resume not found.");
      }
      throw new RepositoryError("IO_ERROR", `Unable to read ${filePath}.`, undefined, {
        cause: error
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new RepositoryError(
        "INVALID_RESUME",
        `Resume file is not valid JSON: ${filePath}`,
        undefined,
        { cause: error }
      );
    }

    const result = ResumeDataSchema.safeParse(parsed);
    if (!result.success) {
      throw new ResumeValidationError(
        result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
          code: issue.code
        }))
      );
    }
    return result.data as ResumeData;
  }

  private async writeResumeFile(filePath: string, resume: ResumeData) {
    const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
      .toString(16)
      .slice(2)}.tmp`;
    try {
      await fs.writeFile(tempPath, `${JSON.stringify(resume, null, 2)}\n`, "utf8");
      await fs.rename(tempPath, filePath);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw new RepositoryError("IO_ERROR", `Unable to write ${filePath}.`, undefined, {
        cause: error
      });
    }
  }

  private async acquireLock(id: string) {
    await this.ensureDirectories();
    const lockPath = join(this.locksDir, `${id}.lock`);
    const startedAt = Date.now();

    while (true) {
      try {
        const handle = await fs.open(lockPath, "wx");
        await handle.writeFile(
          JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() })
        );
        return async () => {
          await handle.close().catch(() => undefined);
          await fs.unlink(lockPath).catch(() => undefined);
        };
      } catch (error) {
        if (errorCode(error) !== "EEXIST") {
          throw new RepositoryError("IO_ERROR", "Unable to acquire resume lock.", undefined, {
            cause: error
          });
        }
        try {
          const stats = await fs.stat(lockPath);
          if (Date.now() - stats.mtimeMs > this.lockStaleMs) {
            await fs.unlink(lockPath).catch(() => undefined);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - startedAt > this.lockTimeoutMs) {
          throw new RepositoryError(
            "LOCK_TIMEOUT",
            "Timed out waiting for another read/write operation on this resume."
          );
        }
        await sleep(40);
      }
    }
  }

  private async backupCurrent(id: string, rawCurrent: string) {
    if (this.backupLimit <= 0) return;
    const dir = join(this.backupsDir, id);
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const name = `${stamp}-${Math.random().toString(16).slice(2, 8)}.json`;
    await fs.writeFile(join(dir, name), rawCurrent, "utf8");
    const entries = (await fs.readdir(dir))
      .filter((entry) => entry.endsWith(".json"))
      .sort();
    const stale = entries.slice(0, Math.max(0, entries.length - this.backupLimit));
    await Promise.all(stale.map((entry) => fs.rm(join(dir, entry), { force: true })));
  }

  async list(): Promise<RepositoryListResult> {
    await this.ensureDirectories();
    const entries = await fs.readdir(this.resumesDir, { withFileTypes: true });
    const resumes: ResumeData[] = [];
    const issues: RepositoryIssue[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json") || entry.name.startsWith(".")) {
        continue;
      }
      try {
        const id = entry.name.slice(0, -".json".length);
        resumes.push(await this.readResumeFile(this.getResumePath(id)));
      } catch (error) {
        issues.push({
          file: entry.name,
          code: error instanceof RepositoryError ? error.code : "INVALID_RESUME",
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }

    resumes.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    return { resumes, issues };
  }

  async summaries(): Promise<{ items: ResumeSummary[]; issues: RepositoryIssue[] }> {
    const result = await this.list();
    return { items: result.resumes.map(toSummary), issues: result.issues };
  }

  async get(id: string): Promise<ResumeData> {
    assertSafeResumeId(id);
    return this.readResumeFile(this.getResumePath(id));
  }

  async create(input: ResumeData): Promise<ResumeData> {
    return this.save(input, undefined);
  }

  /**
   * Saves a resume. New documents omit expectedRevision; existing documents
   * must pass the revision they were loaded from.
   */
  async save(
    input: ResumeData,
    expectedRevision?: number
  ): Promise<ResumeData> {
    assertSafeResumeId(input?.id);
    const parsed = ResumeDataSchema.safeParse(input);
    if (!parsed.success) {
      throw new ResumeValidationError(
        parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
          code: issue.code
        }))
      );
    }

    const resume = parsed.data as ResumeData;
    const filePath = this.getResumePath(resume.id);
    const release = await this.acquireLock(resume.id);
    try {
      let current: ResumeData | null = null;
      let currentRaw: string | null = null;
      try {
        currentRaw = await fs.readFile(filePath, "utf8");
        current = await this.readResumeFile(filePath);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") {
          throw error;
        }
      }

      const nowIso = this.now().toISOString();
      if (current) {
        if (expectedRevision === undefined) {
          throw new RepositoryError(
            "ALREADY_EXISTS",
            `Resume "${resume.id}" already exists.`
          );
        }
        const currentRevision = current.revision ?? 0;
        if (expectedRevision !== currentRevision) {
          throw new RevisionConflictError(currentRevision, current.updatedAt);
        }
        if (currentRaw !== null) {
          await this.backupCurrent(resume.id, currentRaw);
        }
        resume.createdAt = current.createdAt || nowIso;
        resume.revision = currentRevision + 1;
      } else {
        if (expectedRevision !== undefined) {
          throw new RepositoryError("NOT_FOUND", `Resume "${resume.id}" does not exist.`);
        }
        resume.createdAt = resume.createdAt || nowIso;
        resume.revision = 0;
      }

      resume.schemaVersion = CURRENT_SCHEMA_VERSION;
      resume.updatedAt = nowIso;
      await this.writeResumeFile(filePath, resume);
      return resume;
    } finally {
      await release();
    }
  }

  async delete(id: string): Promise<ResumeData> {
    assertSafeResumeId(id);
    const filePath = this.getResumePath(id);
    const release = await this.acquireLock(id);
    try {
      const current = await this.readResumeFile(filePath);
      const currentRaw = JSON.stringify(current, null, 2);
      await this.backupCurrent(id, currentRaw);
      await fs.unlink(filePath);
      return current;
    } catch (error) {
      if (errorCode(error) === "ENOENT") {
        throw new RepositoryError("NOT_FOUND", "Resume not found.");
      }
      throw error;
    } finally {
      await release();
    }
  }

  async exportResume(id: string, format: ResumeExportFormat) {
    const resume = await this.get(id);
    await this.ensureDirectories();
    const extension = format === "markdown" ? "md" : "json";
    const filename = `${sanitizeFileName(resume.title)}-${resume.id.slice(
      0,
      8
    )}.${extension}`;
    const target = join(this.exportsDir, filename);
    const content =
      format === "markdown"
        ? generateResumeMarkdown(resume)
        : `${JSON.stringify(resume, null, 2)}\n`;
    const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
    try {
      await fs.writeFile(tempPath, content, "utf8");
      await fs.rename(tempPath, target);
    } catch (error) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw new RepositoryError("IO_ERROR", "Unable to export resume.", undefined, {
        cause: error
      });
    }
    return { path: target, format, bytes: Buffer.byteLength(content, "utf8") };
  }

  watch(listener: (event: RepositoryWatchEvent) => void): () => void {
    let watcher: FSWatcher | null = null;
    let closed = false;
    const timers = new Map<string, ReturnType<typeof setTimeout>>();

    const start = async () => {
      await this.ensureDirectories();
      if (closed) return;
      watcher = watchFs(this.resumesDir, (_eventType, filename) => {
        const name = typeof filename === "string" ? filename : "";
        if (!name) return;
        const match = name.match(/^([A-Za-z0-9][A-Za-z0-9_-]{0,127})\.json$/);
        if (!match) return;
        const id = match[1];
        const previous = timers.get(id);
        if (previous) clearTimeout(previous);
        timers.set(
          id,
          setTimeout(async () => {
            timers.delete(id);
            try {
              const resume = await this.get(id);
              listener({ type: "change", id, resume });
            } catch (error) {
              if (error instanceof RepositoryError && error.code === "NOT_FOUND") {
                listener({ type: "delete", id });
              } else {
                listener({
                  type: "error",
                  id,
                  error: error instanceof Error ? error.message : String(error)
                });
              }
            }
          }, 120)
        );
      });
      watcher.on("error", (error) => {
        listener({ type: "error", error: error instanceof Error ? error.message : String(error) });
      });
    };

    void start().catch((error) => {
      listener({ type: "error", error: error instanceof Error ? error.message : String(error) });
    });

    return () => {
      closed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      watcher?.close();
    };
  }
}

export const createResumeRepository = (options?: ResumeRepositoryOptions) =>
  new ResumeRepository(options);

export { toSummary as summarizeResume };
