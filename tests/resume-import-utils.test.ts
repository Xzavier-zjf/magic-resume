import { describe, expect, it } from "vitest";
import {
  createResumeFromAIResult,
  createResumeFromJsonImport,
  isSafeLocalImageDataUrl,
  resolveAvatarCrop
} from "../src/app/app/dashboard/resumes/utils";
import { AI_MODEL_CONFIGS } from "../src/config/ai";

describe("PDF avatar crop geometry", () => {
  const pages = [{ width: 1000, height: 1400 }];

  it("returns no avatar when the model does not report one", () => {
    expect(resolveAvatarCrop(undefined, pages)).toEqual({ kind: "none" });
    expect(
      resolveAvatarCrop({ present: false, page: 1 }, pages)
    ).toEqual({ kind: "none" });
  });

  it("converts normalized top-left coordinates into clamped pixel bounds", () => {
    expect(
      resolveAvatarCrop(
        { present: true, page: 1, x: 0.7, y: 0.05, width: 0.25, height: 0.2 },
        pages
      )
    ).toEqual({
      kind: "crop",
      pageIndex: 0,
      sx: 700,
      sy: 70,
      sWidth: 250,
      sHeight: 280
    });

    expect(
      resolveAvatarCrop(
        { present: true, page: 1, x: 0.9, y: 0.9, width: 0.3, height: 0.3 },
        pages
      )
    ).toEqual({
      kind: "crop",
      pageIndex: 0,
      sx: 900,
      sy: 1260,
      sWidth: 100,
      sHeight: 140
    });
  });

  it("rejects invalid pages, negative bounds and tiny crops", () => {
    expect(
      resolveAvatarCrop({ present: true, page: 2, x: 0, y: 0, width: 0.2, height: 0.2 }, pages)
    ).toMatchObject({ kind: "invalid" });
    expect(
      resolveAvatarCrop({ present: true, page: 1, x: -0.1, y: 0, width: 0.2, height: 0.2 }, pages)
    ).toMatchObject({ kind: "invalid" });
    expect(
      resolveAvatarCrop({ present: true, page: 1, x: 0, y: 0, width: 0.002, height: 0.002 }, pages)
    ).toMatchObject({ kind: "invalid" });
    expect(
      resolveAvatarCrop({ present: true, page: 1, x: 0.5, y: 0.5, width: 0, height: 0.2 }, pages)
    ).toMatchObject({ kind: "invalid" });
  });
});

describe("resume import media preservation", () => {
  const photo = `data:image/png;base64,${"A".repeat(96)}`;
  const certificate = `data:image/jpeg;base64,${"B".repeat(96)}`;

  it("retains local photo and certificate data when importing JSON", () => {
    const resume = createResumeFromJsonImport(
      {
        title: "带头像的简历",
        templateId: "modern",
        basic: {
          name: "Ada",
          photo,
          photoConfig: { width: 120, height: 140, visible: true }
        },
        certificates: [{ id: "cert-1", url: certificate, width: 70 }],
        customData: {
          portfolio: [
            {
              id: "custom-1",
              title: "项目集",
              subtitle: "",
              dateRange: "2025",
              description: "保留自定义板块",
              visible: true
            }
          ]
        }
      },
      "2026-12-29T00:00:00.000Z"
    );
    expect(resume.title).toBe("带头像的简历");
    expect(resume.basic.photo).toBe(photo);
    expect(resume.basic.photoConfig?.width).toBe(120);
    expect(resume.certificates[0]?.url).toBe(certificate);
    expect(resume.customData.portfolio?.[0]?.description).toBe("保留自定义板块");
    expect(resume.education).toEqual([]);
    expect(resume.revision).toBe(0);
    expect(resume.id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("rejects malformed JSON shape with a useful field path", () => {
    expect(() => createResumeFromJsonImport(null)).toThrow(/object/);
    expect(() =>
      createResumeFromJsonImport({ title: "Broken", education: "not-an-array" })
    ).toThrow(/education/);
  });

  it("keeps only safe local image data URLs in AI-imported resumes", () => {
    expect(isSafeLocalImageDataUrl(photo)).toBe(true);
    expect(isSafeLocalImageDataUrl("https://example.test/avatar.png")).toBe(false);
    expect(isSafeLocalImageDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);

    const resume = createResumeFromAIResult(
      { title: "AI Resume", basic: { name: "Ada", photo } },
      "resume"
    );
    expect(resume.basic.photo).toBe(photo);

    const rejected = createResumeFromAIResult(
      { title: "AI Resume", basic: { name: "Ada", photo: "https://example.test/x.png" } },
      "resume"
    );
    expect(rejected.basic.photo).toBe("");
  });
});

describe("AI provider endpoint configuration", () => {
  it("resolves DeepSeek's built-in OpenAI-compatible endpoint without a custom endpoint", () => {
    expect(AI_MODEL_CONFIGS.deepseek.url(undefined)).toBe(
      "https://api.deepseek.com/v1/chat/completions"
    );
    expect(AI_MODEL_CONFIGS.deepseek.url("https://example.test/v1/")).toBe(
      "https://example.test/v1/chat/completions"
    );
  });
});
