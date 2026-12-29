import { createFileRoute } from "@tanstack/react-router";
import { AI_MODEL_CONFIGS, type AIModelType } from "@/config/ai";
import {
  MAX_GENERATE_BODY_CHARS,
  MAX_JD_CHARS,
  MAX_JOB_FIELD_CHARS,
  MAX_NOTES_CHARS
} from "@/lib/jobDescriptionImport";
import {
  parseAiJsonPayload,
  parseUpstreamAiError
} from "@/lib/server/ai-json";
import { normalizeGeneratedJobKit } from "@/lib/jobKit";
import {
  formatGeminiErrorMessage,
  getGeminiModelInstance
} from "@/lib/server/gemini";

const buildSystemInstruction = (language: string) => `你是一名资深求职顾问，负责简历定制、岗位匹配评估和求职沟通文案。用户提供一个或多个已有简历中的个人事实（baseResume）、额外个人说明（notes），以及目标公司和岗位 JD。请在不虚构事实的前提下，生成一份针对该岗位定制的完整简历，以及配套的求职沟通素材。

强约束：
1. 只能使用 baseResume 和 notes 中明确提供的事实。禁止编造公司、职位、任职时间、学历、学校、证书、技术栈、项目、量化指标或联系方式。
2. 可以改写措辞、调整重点和顺序、压缩不相关内容，使经历、项目和技能更匹配岗位 JD。工作、教育、项目等真实条目不得凭空新增；如果缺少 JD 要求的信息，请放入顶层 missingInformation 数组，不要补造。
3. 保留 baseResume 中已有的姓名、联系方式、教育和真实经历；除非 notes 提供了更好的表述，否则不要清空这些字段。
4. 使用 ${language} 输出内容文本。
5. 只输出一个合法 JSON 对象，不要 Markdown、解释或代码块。
6. 另外生成岗位匹配评估、首条打招呼语、跟进语和自我介绍，它们同样只能基于 baseResume 和 notes 中的真实事实，不得编造或夸大；不得声称不具备的技能、年限或业绩。greeting 是可直接发送给招聘方的第一条消息，要简短自然、突出与岗位最相关的真实优势；followUp 是对方未回复时的礼貌简短跟进，不要重复首条或施压；selfIntroduction 用 2-4 句概括真实经历与优势。
7. match.score 是 0-100 的整数，表示当前简历与该 JD 的总体匹配度；verdict 只能为 "strong"（约 80 分及以上）、"possible"（约 60-79 分）或 "weak"（约 60 分以下）。strengths 与 gaps 各给出 1-4 条简洁说明；gaps 指出 JD 要求但当前简历中缺少或不足的方面。

输出结构：
{
  "title": "面向岗位的简历标题",
  "basic": {
    "name": "",
    "title": "目标岗位或专业定位",
    "email": "",
    "phone": "",
    "location": "",
    "employementStatus": "",
    "birthDate": ""
  },
  "education": [
    { "school": "", "major": "", "degree": "", "startDate": "", "endDate": "", "gpa": "", "description": ["", ""] }
  ],
  "experience": [
    { "company": "", "position": "", "date": "", "details": ["", ""] }
  ],
  "projects": [
    { "name": "", "role": "", "date": "", "description": ["", ""], "link": "", "linkLabel": "" }
  ],
  "skills": ["", ""],
  "selfEvaluation": ["", ""],
  "missingInformation": ["JD 需要但个人资料中缺少的信息，若没有则为空数组"],
  "match": {
    "score": 0,
    "verdict": "strong 或 possible 或 weak",
    "strengths": ["与岗位要求匹配的真实优势"],
    "gaps": ["JD 要求但当前简历中缺少或不足的方面"]
  },
  "greeting": "给招聘方的第一条打招呼消息",
  "followUp": "对方未回复时的简短跟进消息",
  "selfIntroduction": "2-4 句真实自我介绍"
}`;

export const Route = createFileRoute("/api/resume-generate")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const rawBody = await request.text();
          if (rawBody.length > MAX_GENERATE_BODY_CHARS) {
            return Response.json(
              { ok: false, error: "提交的内容过长，请精简后再试。" },
              { status: 413 }
            );
          }
          let body: Record<string, unknown>;
          try {
            body = rawBody ? JSON.parse(rawBody) : {};
          } catch {
            return Response.json(
              { ok: false, error: "请求内容不是有效的 JSON。" },
              { status: 400 }
            );
          }
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return Response.json(
              { ok: false, error: "请求内容不是有效的 JSON。" },
              { status: 400 }
            );
          }
          const {
            apiKey,
            model,
            modelType = "deepseek",
            apiEndpoint,
            baseResume,
            notes,
            company,
            targetRole,
            jobDescription,
            locale
            } = body as {
            apiKey?: string;
            model?: string;
            modelType?: AIModelType;
            apiEndpoint?: string;
            baseResume?: Record<string, unknown>;
            notes?: string;
            company?: string;
            targetRole?: string;
            jobDescription?: string;
            locale?: string;
          };

          const modelConfig = AI_MODEL_CONFIGS[modelType];
          if (!modelConfig) {
            return Response.json({ ok: false, error: "无效的 AI 服务商。" }, { status: 400 });
          }
          if (!apiKey || !model) {
            return Response.json(
              { ok: false, error: "请先在 AI 服务商中配置 API Key 和模型 ID。" },
              { status: 400 }
            );
          }
          if (!targetRole?.trim() || !jobDescription?.trim()) {
            return Response.json(
              { ok: false, error: "请填写目标岗位和招聘要求（JD）。" },
              { status: 400 }
            );
          }
          if (
            targetRole.trim().length > MAX_JOB_FIELD_CHARS ||
            (company?.trim().length ?? 0) > MAX_JOB_FIELD_CHARS
          ) {
            return Response.json(
              { ok: false, error: "目标公司或目标岗位内容过长，请精简后再试。" },
              { status: 400 }
            );
          }
          if (jobDescription.trim().length > MAX_JD_CHARS) {
            return Response.json(
              { ok: false, error: `招聘要求（JD）最多支持 ${MAX_JD_CHARS} 字。` },
              { status: 400 }
            );
          }
          if ((notes?.trim().length ?? 0) > MAX_NOTES_CHARS) {
            return Response.json(
              { ok: false, error: `补充说明最多支持 ${MAX_NOTES_CHARS} 字。` },
              { status: 400 }
            );
          }
          if (!baseResume && !notes?.trim()) {
            return Response.json(
              {
                ok: false,
                error: "请选择一份已有简历作为资料库，或在补充说明中填写你的真实经历与技能。"
              },
              { status: 400 }
            );
          }

          const systemInstruction = buildSystemInstruction(locale === "en" ? "English" : "Chinese");
          const userContent = [
            `目标公司：${company?.trim() || "未填写"}`,
            `目标岗位：${targetRole.trim()}`,
            `招聘要求 / JD：\n${jobDescription.trim()}`,
            notes?.trim() ? `用户补充的个人事实：\n${notes.trim()}` : "",
            baseResume
              ? `已有简历事实（仅用于复用与改写，禁止编造其中没有的事实）：\n${JSON.stringify(baseResume, null, 2)}`
              : "未提供已有简历；只能依据用户补充的个人事实生成。"
          ]
            .filter(Boolean)
            .join("\n\n");

          let aiContent = "";
          if (modelType === "gemini") {
            const geminiModel = getGeminiModelInstance({
              apiKey,
              model,
              systemInstruction,
              generationConfig: {
                temperature: 0.25,
                responseMimeType: "application/json"
              }
            });
            const result = await geminiModel.generateContent(userContent);
            aiContent = result.response.text();
          } else {
            const requestUrl = modelConfig.url(apiEndpoint);
            if (!requestUrl.startsWith("http")) {
              return Response.json(
                { ok: false, error: "API Endpoint 配置无效。" },
                { status: 400 }
              );
            }
            const response = await fetch(requestUrl, {
              method: "POST",
              headers: modelConfig.headers(apiKey),
              body: JSON.stringify({
                model: modelConfig.requiresModelId ? model : modelConfig.defaultModel,
                temperature: 0.25,
                response_format: { type: "json_object" },
                messages: [
                  { role: "system", content: systemInstruction },
                  { role: "user", content: userContent }
                ]
              })
            });
            const raw = await response.text();
            if (!response.ok) {
              return Response.json(
                {
                  ok: false,
                  error: parseUpstreamAiError(
                    raw,
                    `AI 服务商请求失败：${response.status} ${response.statusText}`
                  )
                },
                { status: response.status }
              );
            }
            const data = raw ? JSON.parse(raw) : {};
            aiContent = data?.choices?.[0]?.message?.content || "";
          }

          const parsed = aiContent ? parseAiJsonPayload(aiContent) : null;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return Response.json(
              { ok: false, error: "AI 未返回有效的简历 JSON。" },
              { status: 502 }
            );
          }
          const parsedRecord = parsed as Record<string, unknown>;
          const extras = normalizeGeneratedJobKit(parsedRecord);
          return Response.json({
            ok: true,
            resume: parsed,
            missingInformation: Array.isArray(parsedRecord.missingInformation)
              ? (parsedRecord.missingInformation as unknown[])
                  .map((item: unknown) => String(item || "").trim())
                  .filter(Boolean)
                  .slice(0, 20)
              : [],
            match: extras.match,
            greeting: extras.greeting,
            followUp: extras.followUp,
            selfIntroduction: extras.selfIntroduction
          });
        } catch (error) {
          console.error("Resume generation error:", error);
          return Response.json(
            {
              ok: false,
              error:
                error instanceof Error
                  ? error.message
                  : formatGeminiErrorMessage(error)
            },
            { status: 500 }
          );
        }
      }
    }
  }
});
