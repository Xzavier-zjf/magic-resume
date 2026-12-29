/**
 * Parses JSON from model text. Models sometimes wrap JSON in a Markdown fence
 * or add a short sentence before/after the object.
 */
export const parseAiJsonPayload = (content: string): unknown | null => {
  const text = content.trim();
  if (!text) return null;
  const candidates = [text];

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  const objectBlock = text.match(/\{[\s\S]*\}/);
  if (objectBlock?.[0]) candidates.push(objectBlock[0]);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next candidate.
    }
  }
  return null;
};

export const extractBase64ImagePayload = (value: string) => {
  const matched = value.match(/^data:(.*?);base64,(.*)$/);
  if (matched) {
    return {
      mimeType: matched[1] || "image/jpeg",
      data: matched[2] || "",
    };
  }
  return {
    mimeType: "image/jpeg",
    data: value,
  };
};

/**
 * Turns an upstream gateway or provider error into a message that is safe to
 * show to the user. HTML error pages are never echoed back.
 */
export const parseUpstreamAiError = (raw: string, fallback: string) => {
  if (!raw) return fallback;
  const text = raw.trim();
  if (/^<!doctype html/i.test(text) || /^<html/i.test(text)) {
    const title = text
      .match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
      ?.replace(/\s+/g, " ")
      .trim();
    return title
      ? `AI 服务商网关错误：${title}`
      : "AI 服务商网关错误，请检查 API Endpoint 是否可用，或稍后重试。";
  }

  try {
    const data = JSON.parse(text) as {
      error?: { message?: string } | string;
      message?: string;
    };
    const message =
      typeof data.error === "string"
        ? data.error
        : data.error?.message || data.message || fallback;
    if (/image_url|vision|multi[-\s]?modal|response_format/i.test(message)) {
      return `当前模型或服务商不支持兼容的图片识别请求：${message}`;
    }
    return message;
  } catch {
    return text || fallback;
  }
};
