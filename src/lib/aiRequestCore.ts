import { AI_MODEL_CONFIGS, type AIModelConfig, type AIModelType } from "@/config/ai";
import type { AIConfigState } from "@/store/useAIConfigStore";

export interface ResolvedAIRequest {
  selectedModel: AIModelType;
  config: AIModelConfig;
  apiKey: string;
  modelId: string;
  apiEndpoint?: string;
  requestModel: string;
  supportsVision: boolean;
}

/**
 * Single source of truth for provider/model/key/endpoint resolution. Handles
 * both the current providerModels shape and the legacy per-provider fields.
 */
export const resolveAIRequest = (state: AIConfigState): ResolvedAIRequest => {
  const selectedModel = state.selectedModel;
  const config = AI_MODEL_CONFIGS[selectedModel];
  const providerModel = state.getSelectedProviderModel();
  const customModel = state.getSelectedCustomModel();
  const fallbackApiKey =
    selectedModel === "doubao"
      ? state.doubaoApiKey
      : selectedModel === "openai"
        ? state.openaiApiKey
        : selectedModel === "gemini"
          ? state.geminiApiKey
          : selectedModel === "custom"
            ? customModel?.apiKey || ""
            : state.deepseekApiKey;
  const fallbackModelId =
    selectedModel === "doubao"
      ? state.doubaoModelId
      : selectedModel === "openai"
        ? state.openaiModelId
        : selectedModel === "gemini"
          ? state.geminiModelId
          : selectedModel === "custom"
            ? customModel?.modelId || ""
            : state.deepseekModelId;
  const fallbackApiEndpoint =
    selectedModel === "openai"
      ? state.openaiApiEndpoint
      : selectedModel === "custom"
        ? customModel?.apiEndpoint
        : undefined;

  const apiKey = providerModel?.apiKey || fallbackApiKey;
  const modelId = providerModel?.modelId || fallbackModelId;
  const apiEndpoint = providerModel?.apiEndpoint || fallbackApiEndpoint;

  return {
    selectedModel,
    config,
    apiKey,
    modelId,
    apiEndpoint,
    requestModel: config.requiresModelId
      ? modelId
      : config.defaultModel || "",
    supportsVision: Boolean(providerModel?.supportsVision),
  };
};
