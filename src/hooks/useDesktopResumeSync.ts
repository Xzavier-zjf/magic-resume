import { useEffect } from "react";
import { toast } from "sonner";
import type { ResumeData } from "@/types/resume";
import type {
  DesktopRepositoryEvent,
  MagicResumeDesktopApi
} from "@/types/desktop";
import { useResumeStore } from "@/store/useResumeStore";

interface Baseline {
  revision: number;
  signature: string;
}

const META_FIELDS = new Set(["revision", "updatedAt", "schemaVersion"]);

/**
 * Deterministic JSON serialization used to detect real edits. Revision and
 * timestamp metadata are owned by the repository and must not cause a save.
 */
export const resumeContentSignature = (resume: ResumeData | null | undefined) => {
  if (!resume) return "";
  const canonicalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) {
        if (META_FIELDS.has(key) || record[key] === undefined) continue;
        sorted[key] = canonicalize(record[key]);
      }
      return sorted;
    }
    return value;
  };
  return JSON.stringify(canonicalize(resume));
};

const SAVE_DEBOUNCE_MS = 600;

const conflictCopyTitle = (local: ResumeData) => {
  const base = local.title.trim() || "Resume";
  return `${base} (冲突副本 / conflict copy)`;
};

const useDesktopSync = (api: MagicResumeDesktopApi | undefined) => {
  useEffect(() => {
    if (!api) return;
    let disposed = false;
    let hydrated = false;
    const baselines = new Map<string, Baseline>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const saving = new Set<string>();
    const pending = new Set<string>();
    const inFlight = new Map<string, Promise<void>>();
    const bufferedEvents: DesktopRepositoryEvent[] = [];

    const getLocal = (id: string) => useResumeStore.getState().resumes[id];
    const replaceResume = (resume: ResumeData, makeActive = false) => {
      if (disposed) return;
      useResumeStore.setState((state) => {
        const resumes = { ...state.resumes, [resume.id]: resume };
        const activeResumeId = makeActive ? resume.id : state.activeResumeId;
        return {
          resumes,
          activeResumeId,
          activeResume: activeResumeId
            ? resumes[activeResumeId] ?? null
            : null
        };
      });
    };

    const scheduleSave = (id: string) => {
      if (disposed) return;
      if (saving.has(id)) {
        pending.add(id);
        return;
      }
      const previous = timers.get(id);
      if (previous) clearTimeout(previous);
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          void flushSave(id);
        }, SAVE_DEBOUNCE_MS)
      );
    };

    const handleConflict = async (
      id: string,
      localSnapshot: ResumeData,
      authoritativeRaw?: ResumeData
    ) => {
      let authoritative = authoritativeRaw;
      if (!authoritative) {
        try {
          const list = await api.listResumes();
          authoritative = list.resumes.find((item) => item.id === id);
        } catch {
          // Handled below as an unresolved conflict.
        }
      }

      const local = getLocal(id) ?? localSnapshot;
      const now = new Date().toISOString();
      const copy: ResumeData = {
        ...structuredClone(local),
        id: globalThis.crypto.randomUUID(),
        title: conflictCopyTitle(local),
        sourceResumeId: id,
        revision: 0,
        schemaVersion: 1,
        createdAt: now,
        updatedAt: now
      };

      let savedCopy: ResumeData | null = null;
      try {
        const result = await api.saveResume({ resume: copy });
        if (result.ok) {
          savedCopy = result.resume;
          baselines.set(savedCopy.id, {
            revision: savedCopy.revision ?? 0,
            signature: resumeContentSignature(savedCopy)
          });
        } else {
          toast.error(`无法保存冲突副本：${result.error.message}`);
        }
      } catch (error) {
        toast.error(
          `无法保存冲突副本：${error instanceof Error ? error.message : String(error)}`
        );
      }

      if (authoritative) {
        baselines.set(id, {
          revision: authoritative.revision ?? 0,
          signature: resumeContentSignature(authoritative)
        });
      }

      useResumeStore.setState((state) => {
        const resumes = { ...state.resumes };
        if (authoritative) resumes[id] = authoritative;
        else delete resumes[id];
        if (savedCopy) resumes[savedCopy.id] = savedCopy;
        const activeResumeId = savedCopy
          ? savedCopy.id
          : state.activeResumeId === id
            ? authoritative
              ? id
              : null
            : state.activeResumeId;
        return {
          resumes,
          activeResumeId,
          activeResume: activeResumeId
            ? resumes[activeResumeId] ?? null
            : null
        };
      });

      if (savedCopy && authoritative) {
        toast.warning("这份简历已被外部更新", {
          description: `已将你的修改保存为冲突副本。原简历已载入最新版本。`,
          duration: 8000
        });
      } else if (!savedCopy) {
        toast.error("检测到版本冲突，你的修改尚未保存，请先复制简历内容。", {
          duration: 12000
        });
      }
    };

    const runSave = async (id: string) => {
      if (disposed) return;
      const local = getLocal(id);
      if (!local) return;
      const baseline = baselines.get(id);
      if (baseline && resumeContentSignature(local) === baseline.signature) return;
      if (saving.has(id)) {
        pending.add(id);
        return;
      }
      saving.add(id);
      const snapshot = local;
      const snapshotSignature = resumeContentSignature(snapshot);
      try {
        const result = await api.saveResume({
          resume: snapshot,
          expectedRevision: baseline?.revision
        });
        if (disposed) return;
        if (!result.ok) {
          if (result.error.code === "REVISION_CONFLICT") {
            await handleConflict(id, snapshot, result.current);
          } else {
            toast.error(`保存简历失败：${result.error.message}`);
          }
          return;
        }
        const saved = result.resume;
        baselines.set(id, {
          revision: saved.revision ?? 0,
          signature: resumeContentSignature(saved)
        });
        const current = getLocal(id);
        if (current && resumeContentSignature(current) === snapshotSignature) {
          replaceResume(saved);
        } else if (current) {
          // A newer local edit arrived while the save was in flight. Keep it
          // and only advance the repository revision.
          const updated = {
            ...current,
            revision: saved.revision,
            schemaVersion: saved.schemaVersion
          };
          useResumeStore.setState((state) => {
            const resumes = { ...state.resumes, [id]: updated };
            return {
              resumes,
              activeResume:
                state.activeResumeId === id ? updated : state.activeResume
            };
          });
          pending.add(id);
        }
      } catch (error) {
        if (!disposed) {
          toast.error(
            `保存简历失败：${error instanceof Error ? error.message : String(error)}`
          );
        }
      } finally {
        saving.delete(id);
        if (pending.delete(id) && !disposed) scheduleSave(id);
      }
    };

    const flushSave = (id: string): Promise<void> => {
      const active = inFlight.get(id);
      if (active) {
        pending.add(id);
        return active;
      }
      const promise = runSave(id);
      inFlight.set(id, promise);
      void promise.finally(() => {
        if (inFlight.get(id) === promise) inFlight.delete(id);
      });
      return promise;
    };

    const flushForClose = async () => {
      const deadline = Date.now() + 2_200;
      while (Date.now() < deadline) {
        for (const [id, timer] of Array.from(timers.entries())) {
          clearTimeout(timer);
          timers.delete(id);
          void flushSave(id);
        }
        const active = Array.from(inFlight.values());
        if (active.length === 0) break;
        await Promise.race([
          Promise.allSettled(active),
          new Promise<void>((resolve) => setTimeout(resolve, 100))
        ]);
      }
    };

    const handleExternal = (event: DesktopRepositoryEvent) => {
      if (disposed) return;
      if (!hydrated) {
        bufferedEvents.push(event);
        return;
      }
      if (event.type === "error") {
        toast.warning(`简历文件监听异常：${event.error ?? "未知错误"}`);
        return;
      }
      if (!event.id) return;

      if (event.type === "delete") {
        const local = getLocal(event.id);
        const baseline = baselines.get(event.id);
        if (!local || !baseline) return;
        if (resumeContentSignature(local) !== baseline.signature) return;
        baselines.delete(event.id);
        useResumeStore.setState((state) => {
          const resumes = { ...state.resumes };
          delete resumes[event.id!];
          const activeResumeId =
            state.activeResumeId === event.id ? null : state.activeResumeId;
          return {
            resumes,
            activeResumeId,
            activeResume: activeResumeId
              ? resumes[activeResumeId] ?? null
              : null
          };
        });
        return;
      }

      const external = event.resume;
      if (!external || external.id !== event.id) return;
      const local = getLocal(event.id);
      const externalSignature = resumeContentSignature(external);
      const externalRevision = external.revision ?? 0;
      if (!local) {
        baselines.set(event.id, {
          revision: externalRevision,
          signature: externalSignature
        });
        const shouldActivate = !useResumeStore.getState().activeResumeId;
        replaceResume(external, shouldActivate);
        if (shouldActivate) {
          toast.info("已载入 Agent 创建的简历");
        }
        return;
      }
      const baseline = baselines.get(event.id);
      if (!baseline) return;
      if (
        baseline.revision === externalRevision &&
        baseline.signature === externalSignature
      ) {
        return;
      }
      if (resumeContentSignature(local) !== baseline.signature) {
        // Local unsaved edits exist. The pending save will detect the
        // revision conflict and preserve both versions.
        return;
      }
      baselines.set(event.id, {
        revision: externalRevision,
        signature: externalSignature
      });
      replaceResume(external);
      toast.info("已载入外部更新", {
        description: "这份简历由 Agent 或另一个进程更新，当前视图已刷新。"
      });
    };

    let unsubscribeStore: (() => void) | null = null;
    let unsubscribeEvents: (() => void) | null = null;
    let unsubscribeFlush: (() => void) | null = null;

    const bootstrap = async () => {
      try {
        unsubscribeEvents = api.onResumesChanged(handleExternal);
        unsubscribeFlush = api.onFlushRequested((requestId) => {
          void flushForClose().finally(() => {
            api.flushComplete(requestId);
          });
        });
        const result = await api.listResumes();
        if (disposed) return;
        const resumes: Record<string, ResumeData> = {};
        for (const resume of result.resumes) {
          resumes[resume.id] = resume;
          baselines.set(resume.id, {
            revision: resume.revision ?? 0,
            signature: resumeContentSignature(resume)
          });
        }
        const previousActive = useResumeStore.getState().activeResumeId;
        const firstId = result.resumes[0]?.id ?? null;
        const activeResumeId =
          previousActive && resumes[previousActive] ? previousActive : firstId;
        hydrated = true;
        useResumeStore.setState({
          resumes,
          activeResumeId,
          activeResume: activeResumeId ? resumes[activeResumeId] ?? null : null
        });

        unsubscribeStore = useResumeStore.subscribe((state, previousState) => {
          if (!hydrated || disposed) return;
          const ids = new Set([
            ...Object.keys(previousState.resumes),
            ...Object.keys(state.resumes)
          ]);
          for (const id of ids) {
            const current = state.resumes[id];
            const previous = previousState.resumes[id];
            if (!current) {
              if (previous && baselines.has(id)) {
                baselines.delete(id);
                const timer = timers.get(id);
                if (timer) clearTimeout(timer);
                timers.delete(id);
                void api
                  .deleteResume(id)
                  .then((result) => {
                    if (!result.ok && result.error?.code !== "NOT_FOUND") {
                      toast.error(`删除简历文件失败：${result.error?.message ?? "未知错误"}`);
                    }
                  })
                  .catch((error) => {
                    toast.error(
                      `删除简历文件失败：${error instanceof Error ? error.message : String(error)}`
                    );
                  });
              }
              continue;
            }
            if (!previous || current !== previous) {
              scheduleSave(id);
            }
          }
        });

        if (result.issues.length > 0) {
          toast.warning(
            `有 ${result.issues.length} 个简历文件无法读取，已保留原文件。`,
            {
              description: result.issues.map((issue) => issue.file).join("、"),
              duration: 10000
            }
          );
        }

        for (const event of bufferedEvents.splice(0)) handleExternal(event);
      } catch (error) {
        if (!disposed) {
          toast.error(
            `无法读取本地简历仓库：${
              error instanceof Error ? error.message : String(error)
            }`
          );
        }
      }
    };

    void bootstrap();

    return () => {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      unsubscribeStore?.();
      unsubscribeEvents?.();
      unsubscribeFlush?.();
    };
  }, [api]);
};

export const useDesktopResumeSync = () => {
  const api =
    typeof window !== "undefined" ? window.magicResumeDesktop : undefined;
  // The API object is created once by the preload script and is stable.
  useDesktopSync(api);
};
