import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { JobRecognitionNotice } from "@/hooks/useJobImageAutoFill";
import { useLocale, useTranslations } from "@/i18n/compat/client";
import type { JobFieldKey } from "@/lib/jobDescriptionImport";
import { cn } from "@/lib/utils";

interface JobRecognitionNoticeCardProps {
  notice: JobRecognitionNotice | null;
  canUndo: boolean;
  onUndo: () => void;
  onReplace: () => void;
  onKeep: () => void;
}

export const JobRecognitionNoticeCard = ({
  notice,
  canUndo,
  onUndo,
  onReplace,
  onKeep,
}: JobRecognitionNoticeCardProps) => {
  const t = useTranslations();
  const locale = useLocale();
  if (!notice) return null;

  const fieldLabels = (fields: JobFieldKey[]) =>
    fields
      .map((field) => t(`jobImport.fields.${field}`))
      .join(locale === "en" ? ", " : "、");
  const hasConflict = notice.conflictFields.length > 0;
  const hasApplied = notice.appliedFields.length > 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "space-y-3 rounded-lg border p-3",
        hasConflict
          ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
          : "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"
      )}
    >
      <div className="flex items-start gap-2">
        {hasConflict ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">
            {hasConflict
              ? t("jobImport.notice.conflictTitle")
              : hasApplied
                ? t("jobImport.notice.appliedTitle")
                : t("jobImport.notice.unchangedTitle")}
          </p>
          {hasConflict && (
            <p className="text-xs leading-5 opacity-80">
              {t("jobImport.notice.conflictDescription", {
                fields: fieldLabels(notice.conflictFields),
              })}
            </p>
          )}
          {hasApplied && (
            <p className="text-xs leading-5 opacity-80">
              {t("jobImport.notice.appliedDescription", {
                fields: fieldLabels(notice.appliedFields),
              })}
            </p>
          )}
          {!hasConflict && !hasApplied && (
            <p className="text-xs leading-5 opacity-80">
              {t("jobImport.notice.unchangedDescription")}
            </p>
          )}
        </div>
      </div>

      {hasConflict && (
        <details className="rounded-md border bg-background/70 p-2 text-foreground">
          <summary className="cursor-pointer text-xs font-medium">
            {t("jobImport.notice.preview")}
          </summary>
          <div className="mt-2 space-y-2 text-xs">
            {(notice.recognized.company || notice.recognized.targetRole) && (
              <div className="space-y-0.5">
                {notice.recognized.company && (
                  <p>
                    <span className="text-muted-foreground">
                      {t("jobImport.fields.company")}:{" "}
                    </span>
                    {notice.recognized.company}
                  </p>
                )}
                {notice.recognized.targetRole && (
                  <p>
                    <span className="text-muted-foreground">
                      {t("jobImport.fields.targetRole")}:{" "}
                    </span>
                    {notice.recognized.targetRole}
                  </p>
                )}
              </div>
            )}
            {notice.recognized.jobDescription && (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-5 text-muted-foreground">
                {notice.recognized.jobDescription}
              </pre>
            )}
          </div>
        </details>
      )}

      {(hasConflict || canUndo) && (
        <div className="flex flex-wrap gap-2">
          {hasConflict && (
            <Button type="button" size="sm" onClick={onReplace}>
              {t("jobImport.notice.replace")}
            </Button>
          )}
          {hasConflict && (
            <Button type="button" size="sm" variant="outline" onClick={onKeep}>
              {t("jobImport.notice.keep")}
            </Button>
          )}
          {canUndo && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={onUndo}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("jobImport.notice.undo")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
