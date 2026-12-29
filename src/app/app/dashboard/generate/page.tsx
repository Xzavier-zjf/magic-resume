import { useEffect, useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  CheckCircle2,
  FileText,
  Loader2,
  Settings,
  Sparkles,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "@/i18n/compat/client";
import { Button } from "@/components/ui/button";
import { JdImageImporter } from "@/components/job-description/JdImageImporter";
import { JobRecognitionNoticeCard } from "@/components/job-description/JobRecognitionNotice";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useJobImageAutoFill } from "@/hooks/useJobImageAutoFill";
import { getSelectedAIRequest } from "@/lib/aiRequest";
import {
  MAX_JD_CHARS,
  MAX_JOB_FIELD_CHARS,
  MAX_NOTES_CHARS,
  type JobFieldKey,
} from "@/lib/jobDescriptionImport";
import { useRouter } from "@/lib/navigation";
import { useAIConfigStore } from "@/store/useAIConfigStore";
import { useGenerateDraftStore } from "@/store/useGenerateDraftStore";
import { useResumeStore } from "@/store/useResumeStore";
import {
  createResumeAIContext,
  createTailoredResumeFromAIResult,
} from "../resumes/utils";

const NO_BASE = "none";
const GENERATE_JOB_FIELDS: JobFieldKey[] = [
  "company",
  "targetRole",
  "jobDescription",
];

const GeneratePage = () => {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const { resumes, addResume, setActiveResume } = useResumeStore();
  const aiConfigured = useAIConfigStore((state) => state.isConfigured());

  const resumeList = useMemo(
    () =>
      Object.values(resumes).sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() -
          new Date(a.updatedAt || a.createdAt).getTime()
      ),
    [resumes]
  );

  const baseResumeId = useGenerateDraftStore((state) => state.baseResumeId);
  const company = useGenerateDraftStore((state) => state.company);
  const targetRole = useGenerateDraftStore((state) => state.targetRole);
  const jobDescription = useGenerateDraftStore(
    (state) => state.jobDescription
  );
  const notes = useGenerateDraftStore((state) => state.notes);
  const setField = useGenerateDraftStore((state) => state.setField);
  const applyFields = useGenerateDraftStore((state) => state.applyFields);
  const setBaseResumeId = useGenerateDraftStore(
    (state) => state.setBaseResumeId
  );
  const resetFields = useGenerateDraftStore((state) => state.resetFields);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRecognizingJd, setIsRecognizingJd] = useState(false);
  const [importResetToken, setImportResetToken] = useState(0);
  const [result, setResult] = useState<{
    resumeId: string;
    missing: string[];
    company: string;
    targetRole: string;
  } | null>(null);

  const autoFill = useJobImageAutoFill({
    values: { company, targetRole, jobDescription },
    applyValues: applyFields,
    fields: GENERATE_JOB_FIELDS,
  });

  useEffect(() => {
    if (baseResumeId === NO_BASE || (baseResumeId && resumes[baseResumeId])) {
      return;
    }
    const nextId = resumeList[0]?.id || NO_BASE;
    if (baseResumeId !== nextId) setBaseResumeId(nextId);
  }, [baseResumeId, resumeList, resumes]);

  const selectedResume =
    baseResumeId && baseResumeId !== NO_BASE ? resumes[baseResumeId] : undefined;

  const reuseChips = useMemo(() => {
    if (!selectedResume) return [];
    const chips: string[] = [];
    if (selectedResume.basic?.photo) {
      chips.push(t("dashboard.generate.reuse.photo"));
    }
    const experienceCount = (selectedResume.experience || []).filter(
      (item) => item.visible !== false
    ).length;
    if (experienceCount > 0) {
      chips.push(
        t("dashboard.generate.reuse.experience", { count: experienceCount })
      );
    }
    const projectCount = (selectedResume.projects || []).filter(
      (item) => item.visible !== false
    ).length;
    if (projectCount > 0) {
      chips.push(
        t("dashboard.generate.reuse.projects", { count: projectCount })
      );
    }
    const certificateCount = (selectedResume.certificates || []).length;
    if (certificateCount > 0) {
      chips.push(
        t("dashboard.generate.reuse.certificates", {
          count: certificateCount,
        })
      );
    }
    const customFieldCount = (selectedResume.basic?.customFields || []).filter(
      (field) => field.visible !== false
    ).length;
    if (customFieldCount > 0) {
      chips.push(
        t("dashboard.generate.reuse.customFields", {
          count: customFieldCount,
        })
      );
    }
    const customSectionCount = Object.values(
      selectedResume.customData || {}
    ).filter((items) => (items || []).length > 0).length;
    if (customSectionCount > 0) {
      chips.push(
        t("dashboard.generate.reuse.customSections", {
          count: customSectionCount,
        })
      );
    }
    if (chips.length === 0) {
      chips.push(t("dashboard.generate.reuse.fallback"));
    }
    return chips;
  }, [selectedResume, t]);

  const handleGenerate = async () => {
    if (isGenerating || isRecognizingJd) return;
    const role = targetRole.trim();
    const jd = jobDescription.trim();
    if (!role || !jd) {
      toast.error(t("dashboard.generate.toast.required"));
      return;
    }
    const extraNotes = notes.trim();
    if (!selectedResume && !extraNotes) {
      toast.error(t("dashboard.generate.toast.sourceRequired"));
      return;
    }
    if (!aiConfigured) {
      toast.error(t("dashboard.generate.toast.aiRequired"));
      return;
    }

    const ai = getSelectedAIRequest();
    if (!ai.config || !ai.apiKey || !ai.requestModel) {
      toast.error(t("dashboard.generate.toast.aiRequired"));
      return;
    }

    setIsGenerating(true);
    setResult(null);
    try {
      const response = await fetch("/api/resume-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: ai.apiKey,
          apiEndpoint: ai.apiEndpoint,
          model: ai.requestModel,
          modelType: ai.selectedModel,
          baseResume: selectedResume
            ? createResumeAIContext(selectedResume)
            : undefined,
          notes: extraNotes || undefined,
          company: company.trim() || undefined,
          targetRole: role,
          jobDescription: jd,
          locale,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(
          data?.error || t("dashboard.generate.toast.failed")
        );
      }

      const tailored = createTailoredResumeFromAIResult(
        selectedResume,
        data.resume,
        {
          company: company.trim(),
          targetRole: role,
          jobDescription: jd,
        }
      );
      const newId = addResume(tailored);
      setActiveResume(newId);
      const missing: string[] = Array.isArray(data.missingInformation)
        ? data.missingInformation
            .map((item: unknown) => String(item || "").trim())
            .filter(Boolean)
        : [];
      const resultInfo = {
        resumeId: newId,
        missing,
        company: company.trim(),
        targetRole: role,
      };
      resetFields();
      autoFill.reset();
      setImportResetToken((token) => token + 1);
      toast.success(t("dashboard.generate.toast.success"));
      if (missing.length) {
        setResult(resultInfo);
        return;
      }
      router.push(`/app/workbench/${newId}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("dashboard.generate.toast.failed")
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <ScrollArea className="h-[calc(100vh-2rem)] w-full">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Sparkles className="h-4 w-4" />
              {t("dashboard.generate.kicker")}
            </div>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {t("dashboard.generate.title")}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              {t("dashboard.generate.description")}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/app/dashboard/ai")}
            className="gap-2"
          >
            <Settings className="h-4 w-4" />
            {t("dashboard.sidebar.ai")}
          </Button>
        </div>

        <div className="grid gap-4 lg:grid-cols-[420px,1fr]">
          <Card className="rounded-lg">
            <CardHeader className="pb-4">
              <CardTitle className="text-base">
                {t("dashboard.generate.form.title")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t("dashboard.generate.form.baseResume")}</Label>
                <Select value={baseResumeId} onValueChange={setBaseResumeId}>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={t("dashboard.generate.form.basePlaceholder")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {resumeList.map((resume) => (
                      <SelectItem key={resume.id} value={resume.id}>
                        {resume.title || t("dashboard.resumes.untitled")}
                      </SelectItem>
                    ))}
                    <SelectItem value={NO_BASE}>
                      {t("dashboard.generate.form.noBase")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("dashboard.generate.form.baseHint")}
                </p>
                {selectedResume && (
                  <div className="rounded-md border bg-muted/30 p-2.5">
                    <p className="text-xs font-medium">
                      {t("dashboard.generate.reuse.title")}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {reuseChips.map((chip) => (
                        <span
                          key={chip}
                          className="rounded-md border bg-background px-2 py-0.5 text-xs text-muted-foreground"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="generate-company">
                  {t("dashboard.generate.form.company")}
                </Label>
                <Input
                  id="generate-company"
                  value={company}
                  onChange={(event) => {
                    setField("company", event.target.value);
                    autoFill.clearNoticeOnManualEdit();
                  }}
                  placeholder={t("dashboard.generate.form.companyPlaceholder")}
                  maxLength={MAX_JOB_FIELD_CHARS}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="generate-role">
                  {t("dashboard.generate.form.targetRole")}
                </Label>
                <Input
                  id="generate-role"
                  value={targetRole}
                  onChange={(event) => {
                    setField("targetRole", event.target.value);
                    autoFill.clearNoticeOnManualEdit();
                  }}
                  placeholder={t("dashboard.generate.form.targetRolePlaceholder")}
                  maxLength={MAX_JOB_FIELD_CHARS}
                />
              </div>

              <div className="space-y-2">
                <JdImageImporter
                  label={
                    <Label htmlFor="generate-jd">
                      {t("dashboard.generate.form.jobDescription")}
                    </Label>
                  }
                  labelExtra={
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {jobDescription.length} / {MAX_JD_CHARS}
                    </span>
                  }
                  disabled={isGenerating}
                  resetToken={importResetToken}
                  onRecognized={autoFill.handleRecognized}
                  onBusyChange={setIsRecognizingJd}
                >
                  <Textarea
                    id="generate-jd"
                    value={jobDescription}
                    onChange={(event) => {
                      setField("jobDescription", event.target.value);
                      autoFill.clearNoticeOnManualEdit();
                    }}
                    placeholder={t("dashboard.generate.form.jdPlaceholder")}
                    rows={9}
                    maxLength={MAX_JD_CHARS}
                    className="resize-none"
                  />
                </JdImageImporter>
                <JobRecognitionNoticeCard
                  notice={autoFill.notice}
                  canUndo={autoFill.canUndo}
                  onUndo={autoFill.undo}
                  onReplace={autoFill.replaceWithRecognized}
                  onKeep={autoFill.keepExisting}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="generate-notes">
                  {t("dashboard.generate.form.notes")}
                </Label>
                <Textarea
                  id="generate-notes"
                  value={notes}
                  onChange={(event) => setField("notes", event.target.value)}
                  placeholder={t("dashboard.generate.form.notesPlaceholder")}
                  rows={4}
                  maxLength={MAX_NOTES_CHARS}
                  className="resize-none"
                />
              </div>

              <p className="text-xs leading-5 text-muted-foreground">
                {t("dashboard.generate.form.privacy")}
              </p>

              <Button
                type="button"
                className="w-full gap-2"
                onClick={handleGenerate}
                disabled={isGenerating || isRecognizingJd}
              >
                {isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {isGenerating
                  ? t("dashboard.generate.actions.generating")
                  : t("dashboard.generate.actions.generate")}
              </Button>
              {!aiConfigured && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                  <span>{t("dashboard.generate.aiNotice")}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => router.push("/app/dashboard/ai")}
                  >
                    {t("dashboard.generate.aiGo")}
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="space-y-4">
            {result && (
              <Card className="rounded-lg border-emerald-200 dark:border-emerald-900">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    {t("dashboard.generate.result.title")}
                  </CardTitle>
                  <CardDescription>
                    {t("dashboard.generate.result.description")}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {(result.company || result.targetRole) && (
                    <p className="text-sm font-medium">
                      {[result.company, result.targetRole]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {result.missing.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">
                        {t("dashboard.generate.result.missingTitle")}
                      </p>
                      <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
                        {result.missing.map((item, index) => (
                          <li key={`${item}-${index}`}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <Button
                    type="button"
                    className="gap-2"
                    onClick={() =>
                      router.push(`/app/workbench/${result.resumeId}`)
                    }
                  >
                    {t("dashboard.generate.result.open")}
                  </Button>
                </CardContent>
              </Card>
            )}

            <Card className="rounded-lg">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText className="h-4 w-4 text-primary" />
                  {t("dashboard.generate.tips.title")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ol className="space-y-3">
                  {[
                    t("dashboard.generate.tips.step1"),
                    t("dashboard.generate.tips.step2"),
                    t("dashboard.generate.tips.step3"),
                  ].map((text, index) => (
                    <li key={text} className="flex gap-3 text-sm leading-6">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                        {index + 1}
                      </span>
                      <span>{text}</span>
                    </li>
                  ))}
                </ol>
                <p className="rounded-lg bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
                  {t("dashboard.generate.tips.note")}
                </p>
              </CardContent>
            </Card>

            <Card className="rounded-lg">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BriefcaseBusiness className="h-4 w-4 text-primary" />
                  {t("dashboard.generate.selection.title")}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1">
                  <Target className="h-3.5 w-3.5 text-muted-foreground" />
                  {selectedResume
                    ? selectedResume.title || t("dashboard.resumes.untitled")
                    : t("dashboard.generate.form.noBase")}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1">
                  <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                  {t("dashboard.generate.selection.jdChars", {
                    count: jobDescription.trim().length,
                  })}
                </span>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </ScrollArea>
  );
};

export default GeneratePage;
