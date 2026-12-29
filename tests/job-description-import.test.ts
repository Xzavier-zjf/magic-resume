import { describe, expect, it } from "vitest";
import {
  mergeRecognizedJobFields,
  normalizeJobDescriptionResult,
  validateJobImportImages,
  type JobDescriptionExtraction,
} from "../src/lib/jobDescriptionImport";
import {
  extractBase64ImagePayload,
  parseAiJsonPayload,
  parseUpstreamAiError,
} from "../src/lib/server/ai-json";
import { resolveAIRequest } from "../src/lib/aiRequestCore";
import type { AIConfigState } from "../src/store/useAIConfigStore";

const smallImage = (mime = "image/png", length = 96) =>
  `data:${mime};base64,${"A".repeat(length)}`;

describe("JD image validation", () => {
  it("accepts 1 to 3 supported data URLs", () => {
    const result = validateJobImportImages([
      smallImage("image/png"),
      smallImage("image/jpeg"),
      smallImage("image/webp"),
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.images).toHaveLength(3);
  });

  it("rejects empty, too many, non-image and invalid payloads", () => {
    expect(validateJobImportImages([])).toEqual({
      ok: false,
      code: "NO_IMAGES",
    });
    expect(
      validateJobImportImages([
        smallImage(),
        smallImage(),
        smallImage(),
        smallImage(),
      ])
    ).toEqual({ ok: false, code: "TOO_MANY_IMAGES" });
    expect(
      validateJobImportImages([smallImage("image/gif")])
    ).toEqual({ ok: false, code: "INVALID_IMAGE" });
    expect(validateJobImportImages(["data:image/png;base64,"])).toEqual({
      ok: false,
      code: "INVALID_IMAGE",
    });
    expect(validateJobImportImages(["https://example.test/job.png"])).toEqual({
      ok: false,
      code: "INVALID_IMAGE",
    });
  });

  it("rejects an image over the per-image decoded size limit", () => {
    // 4.2M base64 chars decode to about 3.15MB, above the 3MB limit.
    expect(
      validateJobImportImages([smallImage("image/png", 4_200_000)])
    ).toEqual({ ok: false, code: "IMAGE_TOO_LARGE" });
  });
});

describe("JD recognition result normalization", () => {
  it("trims fields, accepts common aliases and keeps line structure", () => {
    const result = normalizeJobDescriptionResult({
      companyName: "  Acme   科技  ",
      jobTitle: " 高级后端工程师 ",
      description:
        "岗位职责：\r\n  负责服务   \r\n\r\n\r\n任职要求：\r\n- TypeScript\r\n",
    });
    expect(result.company).toBe("Acme 科技");
    expect(result.targetRole).toBe("高级后端工程师");
    expect(result.jobDescription).toBe(
      "岗位职责：\n  负责服务\n\n任职要求：\n- TypeScript"
    );
  });

  it("turns empty or malformed input into empty fields and caps lengths", () => {
    expect(normalizeJobDescriptionResult(null)).toEqual({
      company: "",
      targetRole: "",
      jobDescription: "",
    });
    const long = normalizeJobDescriptionResult({
      company: "C".repeat(500),
      targetRole: "R".repeat(500),
      jobDescription: "J".repeat(40_000),
    });
    expect(long.company).toHaveLength(200);
    expect(long.targetRole).toHaveLength(200);
    expect(long.jobDescription).toHaveLength(30_000);
  });

  it("joins array descriptions into readable lines", () => {
    const result = normalizeJobDescriptionResult({
      jobDescription: ["岗位职责", "任职要求"],
    });
    expect(result.jobDescription).toBe("岗位职责\n任职要求");
  });
});

describe("JD auto-fill merge", () => {
  const recognized: JobDescriptionExtraction = {
    company: "示例科技",
    targetRole: "高级后端工程师",
    jobDescription: "负责后端服务。\n熟悉 TypeScript。",
  };

  it("fills empty fields without asking", () => {
    const merged = mergeRecognizedJobFields(
      { company: "", targetRole: "", jobDescription: "" },
      recognized
    );
    expect(merged.values).toEqual(recognized);
    expect(merged.applied).toEqual([
      "company",
      "targetRole",
      "jobDescription",
    ]);
    expect(merged.conflicts).toEqual([]);
  });

  it("never overwrites existing different content implicitly", () => {
    const current = {
      company: "我填写的公司",
      targetRole: "",
      jobDescription: "我手动粘贴的 JD",
    };
    const merged = mergeRecognizedJobFields(current, recognized);
    expect(merged.values.company).toBe("我填写的公司");
    expect(merged.values.targetRole).toBe("高级后端工程师");
    expect(merged.values.jobDescription).toBe("我手动粘贴的 JD");
    expect(merged.applied).toEqual(["targetRole"]);
    expect(merged.conflicts).toEqual(["company", "jobDescription"]);
  });

  it("replaces only when explicitly confirmed", () => {
    const current = {
      company: "我填写的公司",
      targetRole: "旧岗位",
      jobDescription: "我手动粘贴的 JD",
    };
    const merged = mergeRecognizedJobFields(current, recognized, undefined, "replace");
    expect(merged.values).toEqual(recognized);
    expect(merged.conflicts).toEqual([]);
    expect(merged.applied).toEqual([
      "company",
      "targetRole",
      "jobDescription",
    ]);
  });

  it("supports field subsets, identical content and missing recognized values", () => {
    const merged = mergeRecognizedJobFields(
      { company: "保留", targetRole: "", jobDescription: "同一份 JD" },
      { ...recognized, jobDescription: "同一份 JD" },
      ["targetRole", "jobDescription"]
    );
    expect(merged.values.company).toBe("保留");
    expect(merged.values.targetRole).toBe("高级后端工程师");
    expect(merged.applied).toEqual(["targetRole"]);
    expect(merged.conflicts).toEqual([]);

    const partial = mergeRecognizedJobFields(
      { company: "", targetRole: "", jobDescription: "" },
      { company: "", targetRole: "只识别到岗位", jobDescription: "" }
    );
    expect(partial.values).toEqual({
      company: "",
      targetRole: "只识别到岗位",
      jobDescription: "",
    });
    expect(partial.applied).toEqual(["targetRole"]);
  });
});

describe("shared AI response parsing", () => {
  it("parses plain, fenced and prose-wrapped JSON", () => {
    expect(parseAiJsonPayload('{"ok":true}')).toEqual({ ok: true });
    expect(
      parseAiJsonPayload('```json\n{"company":"Acme"}\n```')
    ).toEqual({ company: "Acme" });
    expect(
      parseAiJsonPayload('识别结果如下：{"targetRole":"测试工程师"} 请参考。')
    ).toEqual({ targetRole: "测试工程师" });
    expect(parseAiJsonPayload("not json")).toBeNull();
    expect(parseAiJsonPayload("")).toBeNull();
  });

  it("maps upstream gateway and vision errors to readable messages", () => {
    expect(
      parseUpstreamAiError(
        "<html><head><title>502 Bad Gateway</title></head></html>",
        "fallback"
      )
    ).toContain("502 Bad Gateway");
    expect(
      parseUpstreamAiError(
        JSON.stringify({ error: { message: "image_url is not supported by this model" } }),
        "fallback"
      )
    ).toContain("不支持");
    expect(
      parseUpstreamAiError(JSON.stringify({ error: { message: "rate limited" } }), "fallback")
    ).toBe("rate limited");
    expect(parseUpstreamAiError("", "fallback")).toBe("fallback");
  });

  it("extracts mime and data from data URLs and raw base64", () => {
    expect(extractBase64ImagePayload("data:image/webp;base64,QUJD")).toEqual({
      mimeType: "image/webp",
      data: "QUJD",
    });
    expect(extractBase64ImagePayload("QUJD")).toEqual({
      mimeType: "image/jpeg",
      data: "QUJD",
    });
  });
});

describe("shared AI request resolution", () => {
  const model = (overrides: Record<string, unknown> = {}) => ({
    id: "model-1",
    name: "Model",
    modelId: "deepseek-flash",
    apiEndpoint: "",
    apiKey: "provider-key",
    supportsVision: true,
    showApiKey: false,
    ...overrides,
  });

  const state = (overrides: Partial<AIConfigState> = {}) =>
    ({
      selectedModel: "deepseek",
      doubaoApiKey: "",
      doubaoModelId: "",
      deepseekApiKey: "legacy-deepseek-key",
      deepseekModelId: "deepseek-flash",
      openaiApiKey: "",
      openaiModelId: "",
      openaiApiEndpoint: "",
      geminiApiKey: "",
      geminiModelId: "",
      customModels: [],
      selectedCustomModelId: "",
      providerModels: {},
      selectedProviderModelIds: {},
      getSelectedProviderModel: () => undefined,
      getSelectedCustomModel: () => undefined,
      ...overrides,
    }) as unknown as AIConfigState;

  it("prefers the selected provider model and exposes its vision flag", () => {
    const resolved = resolveAIRequest(
      state({
        getSelectedProviderModel: () => model(),
      } as Partial<AIConfigState>)
    );
    expect(resolved.apiKey).toBe("provider-key");
    expect(resolved.modelId).toBe("deepseek-flash");
    expect(resolved.requestModel).toBe("deepseek-flash");
    expect(resolved.supportsVision).toBe(true);
    expect(resolved.selectedModel).toBe("deepseek");
  });

  it("falls back to legacy openai fields and marks vision disabled", () => {
    const resolved = resolveAIRequest(
      state({
        selectedModel: "openai",
        openaiApiKey: "legacy-openai-key",
        openaiModelId: "gpt-legacy",
        openaiApiEndpoint: "https://api.openai.com/v1",
      })
    );
    expect(resolved.apiKey).toBe("legacy-openai-key");
    expect(resolved.modelId).toBe("gpt-legacy");
    expect(resolved.requestModel).toBe("gpt-legacy");
    expect(resolved.apiEndpoint).toBe("https://api.openai.com/v1");
    expect(resolved.supportsVision).toBe(false);
    expect(resolved.config.url(resolved.apiEndpoint)).toBe(
      "https://api.openai.com/v1/chat/completions"
    );
  });

  it("resolves custom provider key, model and endpoint", () => {
    const customModel = {
      id: "custom-1",
      name: "Custom",
      modelId: "vision-custom",
      apiEndpoint: "https://custom.example.test/v1",
      apiKey: "custom-key",
      supportsVision: true,
      showApiKey: false,
    };
    const resolved = resolveAIRequest(
      state({
        selectedModel: "custom",
        getSelectedProviderModel: () => customModel,
        getSelectedCustomModel: () => customModel,
      } as Partial<AIConfigState>)
    );
    expect(resolved.apiKey).toBe("custom-key");
    expect(resolved.modelId).toBe("vision-custom");
    expect(resolved.apiEndpoint).toBe("https://custom.example.test/v1");
    expect(resolved.supportsVision).toBe(true);
  });
});
