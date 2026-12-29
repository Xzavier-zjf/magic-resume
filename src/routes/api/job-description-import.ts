import { createFileRoute } from "@tanstack/react-router";
import { AI_MODEL_CONFIGS, type AIModelType } from "@/config/ai";
import {
  hasJobDescriptionExtraction,
  MAX_JOB_IMAGES,
  MAX_JOB_IMPORT_BODY_CHARS,
  normalizeJobDescriptionResult,
  validateJobImportImages,
  type JobImageValidationErrorCode
} from "@/lib/jobDescriptionImport";
import {
  extractBase64ImagePayload,
  parseAiJsonPayload,
  parseUpstreamAiError
} from "@/lib/server/ai-json";
import {
  formatGeminiErrorMessage,
  getGeminiModelInstance
} from "@/lib/server/gemini";

const jsonError = (error: string, status = 400) =>
  Response.json({ ok: false, error }, { status });

const IMAGE_ERROR_MESSAGES: Record<JobImageValidationErrorCode, string> = {
  NO_IMAGES: "请上传有效的 JPG、PNG 或 WebP 岗位截图。",
  INVALID_IMAGE: "请上传有效的 JPG、PNG 或 WebP 岗位截图。",
  TOO_MANY_IMAGES: `最多只能上传 ${MAX_JOB_IMAGES} 张岗位截图。`,
  IMAGE_TOO_LARGE: "单张岗位截图过大，请压缩或裁剪后再试。",
  TOTAL_TOO_LARGE: "岗位截图总大小过大，请减少图片数量或压缩后再试。"
};

const buildSystemInstruction = () => `你是招聘信息提取助手。用户上传的是 BOSS 直聘、智联招聘等平台上的岗位截图，可能有一张到三张，属于同一个岗位。请从图片中提取当前岗位信息，只输出一个合法 JSON 对象，不要 Markdown、代码块或任何解释。

规则：
1. company：当前招聘公司的名称，以截图文字为准；没有清晰出现时使用空字符串。
2. targetRole：当前岗位名称，以截图文字为准；没有清晰出现时使用空字符串。
3. jobDescription：完整整理当前岗位的招聘要求，包括岗位职责、任职要求、加分项、经验与学历要求、工作地点等。保留截图原文的语言和关键事实，不要翻译、不要总结、不要编造；如果有多张截图，请合并同一岗位的重复内容。
4. 忽略招聘平台界面文字：导航栏、搜索框、登录或注册提示、推荐职位、广告、按钮（例如“立即沟通”“投递简历”）、状态栏和页脚。
5. 无法辨认或截图中不存在的内容请留空，不要猜测。

输出 JSON 结构：
{"company":"","targetRole":"","jobDescription":""}`;

const buildUserText = (imageCount: number) =>
  `请识别以下 ${imageCount} 张岗位截图中的当前岗位信息，并严格按 JSON 结构输出 company、targetRole、jobDescription。`;

const readOpenAIContent = (data: any) => {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) =>
        typeof part?.text === "string" ? part.text : ""
      )
      .join("");
  }
  return "";
};

export const Route = createFileRoute("/api/job-description-import")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const rawBody = await request.text();
          if (rawBody.length > MAX_JOB_IMPORT_BODY_CHARS) {
            return jsonError(
              "岗位截图内容过大，请减少图片数量或裁剪后再试。",
              413
            );
          }
          let body: {
            apiKey?: unknown;
            model?: unknown;
            modelType?: unknown;
            apiEndpoint?: unknown;
            images?: unknown;
          };
          try {
            body = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            return jsonError("请求内容不是有效的 JSON。", 400);
          }
          if (!body || typeof body !== "object") {
            return jsonError("请求内容不是有效的 JSON。", 400);
          }

          const modelType =
            typeof body.modelType === "string" ? body.modelType : "";
          const modelConfig =
            modelType && modelType in AI_MODEL_CONFIGS
              ? AI_MODEL_CONFIGS[modelType as AIModelType]
              : undefined;
          if (!modelConfig) {
            return jsonError("无效的 AI 服务商。", 400);
          }
          const apiKey =
            typeof body.apiKey === "string" ? body.apiKey : "";
          const model = typeof body.model === "string" ? body.model : "";
          if (!apiKey || !model) {
            return jsonError("请先在 AI 服务商中配置 API Key 和模型 ID。", 400);
          }
          const apiEndpoint =
            typeof body.apiEndpoint === "string"
              ? body.apiEndpoint
              : undefined;

          const validatedImages = validateJobImportImages(body.images);
          if (!validatedImages.ok) {
            const status =
              validatedImages.code === "IMAGE_TOO_LARGE" ||
              validatedImages.code === "TOTAL_TOO_LARGE"
                ? 413
                : 400;
            return jsonError(IMAGE_ERROR_MESSAGES[validatedImages.code], status);
          }
          const images = validatedImages.images;

          const systemInstruction = buildSystemInstruction();
          const userText = buildUserText(images.length);
          let aiContent = "";

          if (modelType === "gemini") {
            const imageParts = images.map((image) => {
              const payload = extractBase64ImagePayload(image);
              return {
                inlineData: {
                  mimeType: payload.mimeType,
                  data: payload.data
                }
              };
            });
            const geminiModel = getGeminiModelInstance({
              apiKey,
              model,
              systemInstruction,
              generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json"
              }
            });
            const result = await geminiModel.generateContent([
              { text: userText },
              ...imageParts
            ]);
            aiContent = result.response.text();
          } else {
            const requestUrl = modelConfig.url(apiEndpoint);
            if (!requestUrl.startsWith("http")) {
              return jsonError(
                "API Endpoint 配置无效，请填写类似 https://api.openai.com/v1 的地址。",
                400
              );
            }
            const response = await fetch(requestUrl, {
              method: "POST",
              headers: modelConfig.headers(apiKey),
              body: JSON.stringify({
                model: modelConfig.requiresModelId
                  ? model
                  : modelConfig.defaultModel,
                temperature: 0.1,
                response_format: { type: "json_object" },
                messages: [
                  { role: "system", content: systemInstruction },
                  {
                    role: "user",
                    content: [
                      { type: "text", text: userText },
                      ...images.map((image) => ({
                        type: "image_url",
                        image_url: { url: image }
                      }))
                    ]
                  }
                ]
              })
            });
            const rawResponse = await response.text();
            if (!response.ok) {
              return jsonError(
                parseUpstreamAiError(
                  rawResponse,
                  `AI 服务商请求失败：${response.status} ${response.statusText}`
                ),
                response.status
              );
            }
            let data: unknown;
            try {
              data = rawResponse ? JSON.parse(rawResponse) : {};
            } catch {
              return jsonError(
                "AI 服务商返回了无效响应，请检查 API Endpoint 或稍后重试。",
                502
              );
            }
            aiContent = readOpenAIContent(data);
          }

          const parsed = parseAiJsonPayload(aiContent);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return jsonError("AI 未返回有效的岗位信息，请重试。", 502);
          }
          const result = normalizeJobDescriptionResult(parsed);
          if (!hasJobDescriptionExtraction(result)) {
            return jsonError(
              "未能从图片中识别出岗位信息，请换一张更清晰的截图或手动粘贴。",
              422
            );
          }
          return Response.json({ ok: true, result });
        } catch (error) {
          console.error("Job description image import error:", error);
          const status =
            typeof (error as any)?.status === "number"
              ? (error as any).status
              : 500;
          return jsonError(formatGeminiErrorMessage(error), status);
        }
      }
    }
  }
});
