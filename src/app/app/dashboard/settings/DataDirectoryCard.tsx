import { useEffect, useState } from "react";
import {
  Database,
  FolderOpen,
  Loader2,
  RotateCcw
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "@/i18n/compat/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import type { DesktopRuntimeInfo } from "@/types/desktop";

const DataDirectoryCard = () => {
  const t = useTranslations();
  const [runtime, setRuntime] = useState<DesktopRuntimeInfo | null>(null);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let active = true;
    window.magicResumeDesktop
      ?.getRuntimeInfo()
      .then((info) => {
        if (active) setRuntime(info);
      })
      .catch((error) => console.error("Failed to load desktop storage info:", error));
    return () => {
      active = false;
    };
  }, []);

  if (!runtime) return null;

  const handleChangeDirectory = async (useDefault: boolean) => {
    const api = window.magicResumeDesktop;
    if (!api || switching) return;
    setSwitching(true);
    try {
      const result = await api.changeDataDir({ useDefault });
      if (!result.ok && !result.canceled) {
        toast.error(t("dashboard.settings.storage.changeDirectoryFailed"), {
          description: result.error?.message
        });
      }
    } catch (error) {
      toast.error(t("dashboard.settings.storage.changeDirectoryFailed"), {
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setSwitching(false);
    }
  };

  return (
    <Card className="overflow-hidden border border-gray-200 dark:border-gray-800 shadow-sm">
      <CardHeader className="border-b border-gray-100 dark:border-gray-800/50 pb-6">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 shrink-0">
            <Database className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-xl font-semibold text-gray-900 dark:text-gray-100">
              {t("dashboard.settings.storage.title")}
            </CardTitle>
            <CardDescription className="text-base text-gray-500 dark:text-gray-400 leading-relaxed">
              {t("dashboard.settings.storage.description")}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-sm text-gray-500 dark:text-gray-400">
              {t("dashboard.settings.storage.dataDir")}
            </span>
            <span className="rounded-full bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-300">
              {runtime.isCustomDataDir
                ? t("dashboard.settings.storage.customDirectory")
                : t("dashboard.settings.storage.defaultDirectory")}
            </span>
          </div>
          <code className="block break-all rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 px-3 py-2 font-mono text-sm text-gray-800 dark:text-gray-200">
            {runtime.dataDir}
          </code>
          {!runtime.dataDirLocked && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={switching}
                onClick={() => void handleChangeDirectory(false)}
              >
                {switching ? (
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                ) : (
                  <FolderOpen className="h-4 w-4 mr-1.5" />
                )}
                {switching
                  ? t("dashboard.settings.storage.changingDirectory")
                  : t("dashboard.settings.storage.changeDirectory")}
              </Button>
              {runtime.isCustomDataDir && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={switching}
                  onClick={() => void handleChangeDirectory(true)}
                >
                  <RotateCcw className="h-4 w-4 mr-1.5" />
                  {t("dashboard.settings.storage.resetDirectory")}
                </Button>
              )}
            </div>
          )}
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
            {runtime.dataDirLocked
              ? t("dashboard.settings.storage.directoryLocked")
              : t("dashboard.settings.storage.directoryHint")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
};

export default DataDirectoryCard;
