import { describe, expect, it } from "vitest";
import {
  createResumeAIContext,
  createResumeFromAIResult,
  createResumeFromJsonImport,
  createTailoredResumeFromAIResult,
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

describe("AI tailored resume variants", () => {
  const photo = `data:image/png;base64,${"P".repeat(96)}`;
  const certificate = `data:image/jpeg;base64,${"C".repeat(96)}`;
  const base = createResumeFromJsonImport(
    {
      title: "Ada 基础简历",
      templateId: "modern",
      targetRole: "后端工程师",
      jobDescription: "旧岗位的 JD",
      basic: {
        name: "Ada",
        email: "ada@example.test",
        phone: "13800000000",
        location: "上海",
        photo,
        photoConfig: { width: 120, height: 140, visible: true },
        githubKey: "ada",
        customFields: [
          { id: "cf-1", label: "作品集", value: "https://example.test/ada" }
        ]
      },
      education: [
        {
          id: "edu-1",
          school: "Analytical University",
          major: "Computer Science",
          description: "<ul><li>数据结构</li></ul>"
        }
      ],
      experience: [
        {
          id: "exp-1",
          company: "Engine Lab",
          position: "Software Engineer",
          date: "2021-2023",
          details: "<ul><li>维护本地优先的服务</li></ul>"
        },
        {
          id: "exp-hidden",
          company: "Hidden Co",
          position: "Intern",
          date: "2020",
          details: "<ul><li>不应发送给模型</li></ul>",
          visible: false
        }
      ],
      skillContent: "<ul><li>TypeScript</li></ul>",
      selfEvaluationContent: "<ul><li>旧自我评价</li></ul>",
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

  const modelResult = {
    title: "模型给的标题",
    basic: {
      name: "Model Invented Name",
      title: "高级后端工程师",
      email: "invented@example.test",
      phone: "000",
      location: "Mars"
    },
    education: [
      {
        school: "Analytical University",
        major: "Computer Science",
        degree: "本科",
        startDate: "2017",
        endDate: "2021",
        gpa: "",
        description: ["数据结构"]
      }
    ],
    experience: [
      {
        company: "Engine Lab",
        position: "Software Engineer",
        date: "2021-2023",
        details: ["面向岗位改写的真实经历"]
      }
    ],
    projects: [
      {
        name: "本地优先简历工具",
        role: "作者",
        date: "2024",
        description: ["真实项目"]
      }
    ],
    skills: ["TypeScript", "Node.js"],
    selfEvaluation: ["与目标岗位匹配的评价"],
    missingInformation: ["团队规模"]
  };

  it("creates a new version with a fresh id while preserving identity, media and layout", () => {
    const tailored = createTailoredResumeFromAIResult(base, modelResult, {
      company: "Acme",
      targetRole: "高级后端工程师",
      jobDescription: "新的岗位职责与任职要求",
      nowIso: "2026-12-29T01:00:00.000Z"
    });

    expect(tailored.id).not.toBe(base.id);
    expect(tailored.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(tailored.revision).toBe(0);
    expect(tailored.sourceResumeId).toBe(base.id);
    expect(tailored.title).toBe("Acme · 高级后端工程师");
    expect(tailored.versionName).toBe("高级后端工程师");
    expect(tailored.targetRole).toBe("高级后端工程师");
    expect(tailored.jobDescription).toBe("新的岗位职责与任职要求");
    expect(tailored.createdAt).toBe("2026-12-29T01:00:00.000Z");

    // Verified personal identity and media always come from the base resume.
    expect(tailored.basic.name).toBe("Ada");
    expect(tailored.basic.email).toBe("ada@example.test");
    expect(tailored.basic.phone).toBe("13800000000");
    expect(tailored.basic.location).toBe("上海");
    expect(tailored.basic.photo).toBe(photo);
    expect(tailored.basic.photoConfig?.width).toBe(120);
    expect(tailored.basic.githubKey).toBe("ada");
    expect(tailored.basic.customFields?.[0]?.label).toBe("作品集");
    // The headline is tailored to the target role.
    expect(tailored.basic.title).toBe("高级后端工程师");

    expect(tailored.templateId).toBe("modern");
    expect(tailored.certificates[0]?.url).toBe(certificate);
    expect(tailored.customData.portfolio?.[0]?.description).toBe("保留自定义板块");
    expect(tailored.menuSections).toEqual(base.menuSections);
    expect(tailored.globalSettings).toEqual(base.globalSettings);

    // Textual content is tailored by the model.
    expect(tailored.education[0]?.degree).toBe("本科");
    expect(tailored.experience[0]?.details).toContain("面向岗位改写的真实经历");
    expect(tailored.projects[0]?.name).toBe("本地优先简历工具");
    expect(tailored.skillContent).toContain("Node.js");
    expect(tailored.selfEvaluationContent).toContain("与目标岗位匹配的评价");

    // The source resume object is never mutated.
    expect(base.targetRole).toBe("后端工程师");
    expect(base.jobDescription).toBe("旧岗位的 JD");
    expect(base.experience[0]?.details).toContain("维护本地优先的服务");
    expect(base.analysisHistory ?? []).toEqual([]);
    expect(tailored.analysisHistory).toEqual([]);
  });

  it("builds a resume from notes alone when no base resume exists", () => {
    const tailored = createTailoredResumeFromAIResult(undefined, modelResult, {
      targetRole: "后端工程师",
      jobDescription: "岗位要求"
    });
    expect(tailored.sourceResumeId).toBeUndefined();
    expect(tailored.basic.name).toBe("Model Invented Name");
    expect(tailored.basic.email).toBe("invented@example.test");
    expect(tailored.basic.photo).toBe("");
    expect(tailored.basic.title).toBe("高级后端工程师");
    expect(tailored.experience[0]?.details).toContain("面向岗位改写的真实经历");
    expect(tailored.title).toBe("后端工程师");
    expect(tailored.revision).toBe(0);
  });

  it("keeps base sections when the model omits them", () => {
    const tailored = createTailoredResumeFromAIResult(
      base,
      { basic: { title: "高级后端工程师" }, skills: [], selfEvaluation: [] },
      { targetRole: "高级后端工程师", jobDescription: "JD" }
    );
    expect(tailored.experience).toHaveLength(2);
    expect(tailored.education).toHaveLength(1);
    expect(tailored.skillContent).toBe(base.skillContent);
    expect(tailored.selfEvaluationContent).toBe(base.selfEvaluationContent);
  });

  it("sends only visible text facts to the model, never photos or certificates", () => {
    const context = createResumeAIContext(base);
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain("data:image");
    expect(serialized).not.toContain("P".repeat(48));
    expect(serialized).not.toContain("C".repeat(48));
    expect(serialized).not.toContain("Hidden Co");
    expect(serialized).not.toContain("不应发送给模型");
    expect(context.basic.name).toBe("Ada");
    expect(context.basic.customFields[0]).toEqual({
      label: "作品集",
      value: "https://example.test/ada"
    });
    expect(context.experience).toHaveLength(1);
    expect(context.education[0]?.school).toBe("Analytical University");
  });

  it("converts model self-evaluation lists into resume HTML", () => {
    const resume = createResumeFromAIResult(
      {
        title: "AI Resume",
        basic: { name: "Ada" },
        skills: ["TypeScript"],
        selfEvaluation: ["善于排查问题", "熟悉本地优先架构"]
      },
      "resume"
    );
    expect(resume.skillContent).toContain("TypeScript");
    expect(resume.selfEvaluationContent).toContain("<ul>");
    expect(resume.selfEvaluationContent).toContain("善于排查问题");
    expect(resume.selfEvaluationContent).toContain("熟悉本地优先架构");
  });
});
