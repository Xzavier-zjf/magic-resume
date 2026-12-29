import type { ResumeData } from "@magic-resume/core";

export interface DesktopRepositoryIssue {
  file: string;
  code: string;
  message: string;
}

export interface DesktopRuntimeInfo {
  dataDir: string;
  defaultDataDir: string;
  configPath: string;
  isCustomDataDir: boolean;
  dataDirLocked: boolean;
  version: string;
  platform: string;
  nodeVersion: string;
}

export interface DesktopSaveSuccess {
  ok: true;
  resume: ResumeData;
}

export interface DesktopSaveFailure {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  current?: ResumeData;
}

export type DesktopSaveResult = DesktopSaveSuccess | DesktopSaveFailure;

export interface DesktopDeleteResult {
  ok: boolean;
  error?: { code: string; message: string };
}

export interface DesktopChangeDataDirResult {
  ok: boolean;
  canceled?: boolean;
  dataDir?: string;
  migrated?: boolean;
  error?: { code: string; message: string };
}

export interface DesktopRepositoryEvent {
  type: "change" | "delete" | "error";
  id?: string;
  resume?: ResumeData;
  error?: string;
}

export interface MagicResumeDesktopApi {
  isDesktop: true;
  getRuntimeInfo(): Promise<DesktopRuntimeInfo>;
  listResumes(): Promise<{
    resumes: ResumeData[];
    issues: DesktopRepositoryIssue[];
    dataDir: string;
  }>;
  saveResume(input: {
    resume: ResumeData;
    expectedRevision?: number;
  }): Promise<DesktopSaveResult>;
  deleteResume(id: string): Promise<DesktopDeleteResult>;
  changeDataDir(options?: {
    useDefault?: boolean;
  }): Promise<DesktopChangeDataDirResult>;
  onResumesChanged(
    listener: (event: DesktopRepositoryEvent) => void
  ): () => void;
  onFlushRequested(listener: (requestId: string) => void): () => void;
  flushComplete(requestId: string): void;
  setLocale(locale: "zh" | "en"): Promise<void>;
  getPreference(key: string): string | null;
  setPreference(key: string, value: string): boolean;
  removePreference(key: string): boolean;
}
