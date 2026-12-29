import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
} from "react";
import { ImagePlus, Loader2, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLocale, useTranslations } from "@/i18n/compat/client";
import { useRouter } from "@/lib/navigation";
import { getSelectedAIRequest } from "@/lib/aiRequest";
import {
  hasJobDescriptionExtraction,
  MAX_JOB_IMAGES,
  normalizeJobDescriptionResult,
  type JobDescriptionExtraction,
} from "@/lib/jobDescriptionImport";
import { cn } from "@/lib/utils";
import { useAIConfigStore } from "@/store/useAIConfigStore";
import {
  compressJobScreenshot,
  isAllowedJobImageType,
  JobScreenshotError,
} from "@/utils/jobScreenshot";

interface JdImageImporterProps {
  label: ReactNode;
  labelExtra?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  resetToken?: number;
  onRecognized: (result: JobDescriptionExtraction) => void;
  onBusyChange?: (busy: boolean) => void;
}

/**
 * Adds image recognition to a job-description field. The component owns image
 * selection, local compression, the recognition request and thumbnails; the
 * containing page owns the merge/conflict/undo behavior for its form fields.
 */
export const JdImageImporter = ({
  label,
  labelExtra,
  children,
  disabled = false,
  resetToken,
  onRecognized,
  onBusyChange,
}: JdImageImporterProps) => {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const preparingRef = useRef(false);
  const imagesRef = useRef<string[]>([]);

  const [images, setImages] = useState<string[]>([]);
  imagesRef.current = images;
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const aiConfigured = useAIConfigStore((state) => state.isConfigured());
  const supportsVision = useAIConfigStore((state) =>
    Boolean(state.getSelectedProviderModel()?.supportsVision)
  );
  const blocked = !aiConfigured
    ? "not-configured"
    : !supportsVision
      ? "vision-required"
      : null;

  const blockedMessage = (reason: "not-configured" | "vision-required") =>
    reason === "not-configured"
      ? t("jobImport.notConfigured")
      : t("jobImport.visionRequired");

  const getReadiness = () => {
    const request = getSelectedAIRequest();
    if (!request.config || !request.apiKey || !request.requestModel) {
      return { ok: false as const, reason: "not-configured" as const };
    }
    if (!request.supportsVision) {
      return { ok: false as const, reason: "vision-required" as const };
    }
    return { ok: true as const, request };
  };

  const setBusy = (busy: boolean) => {
    setIsRecognizing(busy);
    onBusyChange?.(busy);
  };

  const abortCurrent = () => {
    runIdRef.current += 1;
    controllerRef.current?.abort();
    controllerRef.current = null;
  };

  const screenshotErrorMessage = (caught: unknown) => {
    if (caught instanceof JobScreenshotError) {
      if (caught.code === "unsupported-type") {
        return t("jobImport.errors.unsupported");
      }
      if (caught.code === "decode-failed") {
        return t("jobImport.errors.decodeFailed");
      }
      return t("jobImport.errors.tooLarge");
    }
    return null;
  };

  const runRecognition = async (sourceImages: string[]) => {
    if (disabled || sourceImages.length === 0) return;
    const readiness = getReadiness();
    if (!readiness.ok) {
      const message = blockedMessage(readiness.reason);
      setError(message);
      toast.error(message);
      return;
    }

    abortCurrent();
    const runId = runIdRef.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      const { request } = readiness;
      const response = await fetch("/api/job-description-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          apiKey: request.apiKey,
          apiEndpoint: request.apiEndpoint,
          model: request.requestModel,
          modelType: request.selectedModel,
          images: sourceImages,
          locale,
        }),
      });
      const responseText = await response.text();
      let data: any = null;
      try {
        data = responseText ? JSON.parse(responseText) : null;
      } catch {
        data = null;
      }
      if (!response.ok || !data?.ok) {
        const raw = data?.error || responseText || t("jobImport.errors.failed");
        const message =
          /^<!doctype html/i.test(String(raw).trim()) ||
          /^<html/i.test(String(raw).trim())
            ? t("jobImport.errors.failed")
            : String(raw);
        throw new Error(message);
      }
      const result = normalizeJobDescriptionResult(data.result);
      if (!hasJobDescriptionExtraction(result)) {
        throw new Error(t("jobImport.errors.empty"));
      }
      if (runId !== runIdRef.current) return;
      onRecognized(result);
      if (!result.jobDescription) {
        toast.warning(t("jobImport.warnings.jdMissing"));
      } else {
        toast.success(t("jobImport.recognizedToast"));
      }
    } catch (caught) {
      if (
        runId !== runIdRef.current ||
        (caught as { name?: string } | null)?.name === "AbortError"
      ) {
        return;
      }
      const message =
        caught instanceof Error && caught.message
          ? caught.message
          : t("jobImport.errors.failed");
      setError(message);
      toast.error(message);
    } finally {
      if (runId === runIdRef.current) {
        controllerRef.current = null;
        setBusy(false);
      }
    }
  };

  const addFiles = async (files: File[]) => {
    if (
      disabled ||
      isRecognizing ||
      preparingRef.current ||
      files.length === 0
    ) {
      return;
    }
    const readiness = getReadiness();
    if (!readiness.ok) {
      const message = blockedMessage(readiness.reason);
      setError(message);
      toast.error(message);
      return;
    }
    const currentImages = imagesRef.current;
    if (currentImages.length + files.length > MAX_JOB_IMAGES) {
      const message = t("jobImport.errors.tooMany");
      setError(message);
      toast.error(message);
      return;
    }
    if (files.some((file) => !isAllowedJobImageType(file.type))) {
      const message = t("jobImport.errors.unsupported");
      setError(message);
      toast.error(message);
      return;
    }

    preparingRef.current = true;
    try {
      const compressed = await Promise.all(
        files.map((file) => compressJobScreenshot(file))
      );
      const nextImages = [...imagesRef.current, ...compressed].slice(
        0,
        MAX_JOB_IMAGES
      );
      setImages(nextImages);
      setError(null);
      void runRecognition(nextImages);
    } catch (caught) {
      const message =
        screenshotErrorMessage(caught) || t("jobImport.errors.failed");
      setError(message);
      toast.error(message);
    } finally {
      preparingRef.current = false;
    }
  };

  const removeImage = (index: number) => {
    if (disabled) return;
    abortCurrent();
    setImages((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
    setError(null);
    setBusy(false);
  };

  const clearImages = () => {
    if (disabled) return;
    abortCurrent();
    setImages([]);
    setError(null);
    setBusy(false);
  };

  const openPicker = () => {
    if (disabled || isRecognizing) return;
    const readiness = getReadiness();
    if (!readiness.ok) {
      const message = blockedMessage(readiness.reason);
      setError(message);
      toast.error(message);
      return;
    }
    inputRef.current?.click();
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addFiles(files);
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    const imageFiles = files.filter((file) =>
      file.type.startsWith("image/")
    );
    if (imageFiles.length === 0) return;
    event.preventDefault();
    void addFiles(imageFiles);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragActive(true);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    if (disabled) return;
    void addFiles(Array.from(event.dataTransfer.files ?? []));
  };

  const previousResetToken = useRef(resetToken);
  useEffect(() => {
    if (previousResetToken.current === resetToken) return;
    previousResetToken.current = resetToken;
    abortCurrent();
    setImages([]);
    setError(null);
    setBusy(false);
    // Only the explicit reset token should clear the selected screenshots.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetToken]);

  useEffect(
    () => () => {
      runIdRef.current += 1;
      controllerRef.current?.abort();
    },
    []
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label}
        <div className="flex flex-wrap items-center gap-2">
          {labelExtra}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={openPicker}
            disabled={disabled || isRecognizing}
            aria-busy={isRecognizing}
          >
            {isRecognizing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            {isRecognizing
              ? t("jobImport.actionBusy")
              : t("jobImport.action")}
          </Button>
        </div>
      </div>

      <div
        className={cn(
          "rounded-md transition-shadow",
          dragActive && "ring-2 ring-primary ring-offset-2 ring-offset-background"
        )}
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
      >
        {children}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        className="hidden"
        onChange={handleInputChange}
      />

      {blocked && (
        <div className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300 sm:flex-row sm:items-center sm:justify-between">
          <span>{blockedMessage(blocked)}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => router.push("/app/dashboard/ai")}
          >
            {t("jobImport.goConfigure")}
          </Button>
        </div>
      )}

      {images.length > 0 && (
        <div className="flex flex-wrap items-start gap-2">
          {images.map((image, index) => (
            <div
              key={`${index}-${image.slice(-24)}`}
              className="relative h-16 w-16 shrink-0 overflow-hidden rounded-md border bg-muted"
            >
              <img
                src={image}
                alt=""
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                aria-label={t("jobImport.remove")}
                title={t("jobImport.remove")}
                className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm hover:bg-background"
                onClick={() => removeImage(index)}
                disabled={disabled}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <div className="flex min-w-[140px] flex-1 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">
              {t("jobImport.imageCount", {
                count: images.length,
                max: MAX_JOB_IMAGES,
              })}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => void runRecognition(imagesRef.current)}
                disabled={disabled || isRecognizing}
              >
                <RefreshCw className="h-3 w-3" />
                {t("jobImport.retry")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-xs"
                onClick={clearImages}
                disabled={disabled}
              >
                <Trash2 className="h-3 w-3" />
                {t("jobImport.clear")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {isRecognizing && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs text-muted-foreground"
        >
          {t("jobImport.recognizing")}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="text-xs leading-5 text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}

      <p className="text-xs leading-5 text-muted-foreground">
        {t("jobImport.hint")}
      </p>
    </div>
  );
};
