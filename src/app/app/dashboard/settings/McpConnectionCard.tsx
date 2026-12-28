import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  FolderOpen,
  Loader2,
  PlugZap,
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

const McpConnectionCard = () => {
  const t = useTranslations();
  const [runtime, setRuntime] = useState<DesktopRuntimeInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    let active = true;
    window.magicResumeDesktop
      ?.getRuntimeInfo()
      .then((info) => {
        if (active) setRuntime(info);
      })
      .catch((error) => console.error("Failed to load MCP runtime info:", error));
    return () => {
      active = false;
    };
  }, []);

  const config = useMemo(() => {
    if (!runtime) return "";
    return JSON.stringify(
      {
        mcpServers: {
          "magic-resume": {
            command: "node",
            args: [runtime.mcpEntryPath],
            ...(runtime.dataDirLocked
              ? { env: { MAGIC_RESUME_DATA_DIR: runtime.dataDir } }
              : {})
          }
        }
      },
      null,
      2
    );
  }, [runtime]);

  if (!runtime) return null;

  const handleChangeDirectory = async (useDefault: boolean) => {
    const api = window.magicResumeDesktop;
    if (!api || switching) return;
    setSwitching(true);
    try {
      const result = await api.changeDataDir({ useDefault });
      if (!result.ok && !result.canceled) {
        toast.error(t("dashboard.settings.mcp.changeDirectoryFailed"), {
          description: result.error?.message
        });
      }
    } catch (error) {
      toast.error(t("dashboard.settings.mcp.changeDirectoryFailed"), {
        description: error instanceof Error ? error.message : String(error)
      });
    } finally {
      setSwitching(false);
    }
  };

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(config);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      console.error("Failed to copy MCP configuration:", error);
    }
  };

  return (
    <Card className="overflow-hidden border border-gray-200 dark:border-gray-800 shadow-sm">
      <CardHeader className="border-b border-gray-100 dark:border-gray-800/50 pb-6">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 shrink-0">
            <PlugZap className="h-6 w-6 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-xl font-semibold text-gray-900 dark:text-gray-100">
              {t("dashboard.settings.mcp.title")}
            </CardTitle>
            <CardDescription className="text-base text-gray-500 dark:text-gray-400 leading-relaxed">
              {t("dashboard.settings.mcp.description")}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-6 space-y-5">
        <div className="space-y-3 text-sm">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-gray-500 dark:text-gray-400">
                {t("dashboard.settings.mcp.dataDir")}
              </span>
              <span className="rounded-full bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-xs text-gray-600 dark:text-gray-300">
                {runtime.isCustomDataDir
                  ? t("dashboard.settings.mcp.customDirectory")
                  : t("dashboard.settings.mcp.defaultDirectory")}
              </span>
            </div>
            <code className="block break-all rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 px-3 py-2 font-mono text-gray-800 dark:text-gray-200">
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
                    ? t("dashboard.settings.mcp.changingDirectory")
                    : t("dashboard.settings.mcp.changeDirectory")}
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
                    {t("dashboard.settings.mcp.resetDirectory")}
                  </Button>
                )}
              </div>
            )}
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              {runtime.dataDirLocked
                ? t("dashboard.settings.mcp.directoryLocked")
                : t("dashboard.settings.mcp.directoryHint")}
            </p>
          </div>
          <div>
            <div className="text-gray-500 dark:text-gray-400 mb-1">
              {t("dashboard.settings.mcp.entry")}
            </div>
            <code className="block break-all rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 px-3 py-2 font-mono text-gray-800 dark:text-gray-200">
              {runtime.mcpEntryPath}
            </code>
          </div>
        </div>
        <div className="relative">
          <div className="text-sm text-gray-500 dark:text-gray-400 mb-2">
            {t("dashboard.settings.mcp.config")}
          </div>
          <pre className="max-h-72 overflow-auto rounded-xl bg-gray-950 text-gray-100 p-4 text-xs leading-relaxed">
            {config}
          </pre>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copyConfig}
            className="absolute right-3 bottom-3 bg-gray-900/90 text-white border-gray-700 hover:bg-gray-800 hover:text-white"
          >
            {copied ? (
              <Check className="h-4 w-4 mr-1.5" />
            ) : (
              <Copy className="h-4 w-4 mr-1.5" />
            )}
            {copied
              ? t("dashboard.settings.mcp.copied")
              : t("dashboard.settings.mcp.copy")}
          </Button>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
          {t("dashboard.settings.mcp.requirement")}
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
          {t("dashboard.settings.mcp.security")}
        </p>
      </CardContent>
    </Card>
  );
};

export default McpConnectionCard;
