import { describe, expect, it } from "vitest";
import { parseJobKit } from "../packages/resume-core/src/jobKit";
import { normalizeGeneratedJobKit } from "../src/lib/jobKit";

describe("AI generated job kit extras", () => {
  it("normalizes match, greeting, follow-up and self-introduction", () => {
    const extras = normalizeGeneratedJobKit({
      match: {
        score: 87.4,
        verdict: "strong",
        strengths: [" TypeScript ", "本地优先架构", "", 42],
        gaps: ["Kubernetes 经验"],
      },
      greeting: "  您好，我有相关后端经验。  ",
      followUp: " 期待进一步沟通。 ",
      selfIntroduction: "  我是一名后端工程师。 ",
    });
    expect(extras.match).toEqual({
      score: 87,
      verdict: "strong",
      strengths: ["TypeScript", "本地优先架构"],
      gaps: ["Kubernetes 经验"],
    });
    expect(extras.greeting).toBe("您好，我有相关后端经验。");
    expect(extras.followUp).toBe("期待进一步沟通。");
    expect(extras.selfIntroduction).toBe("我是一名后端工程师。");
  });

  it("derives verdict from a score and clamps out-of-range values", () => {
    expect(normalizeGeneratedJobKit({ match: { score: "63.6" } }).match).toMatchObject({
      score: 64,
      verdict: "possible",
    });
    expect(normalizeGeneratedJobKit({ match: { score: 150 } }).match).toMatchObject({
      score: 100,
      verdict: "strong",
    });
    expect(normalizeGeneratedJobKit({ match: { score: -5 } }).match).toMatchObject({
      score: 0,
      verdict: "weak",
    });
    expect(normalizeGeneratedJobKit({ match: { score: "unknown" } }).match).toBeNull();
  });

  it("tolerates older responses without AI extras", () => {
    expect(normalizeGeneratedJobKit(undefined)).toEqual({
      match: null,
      greeting: "",
      followUp: "",
      selfIntroduction: "",
    });
    expect(normalizeGeneratedJobKit({ resume: { title: "Older" } }).match).toBeNull();
  });
});

describe("portable job kit schema", () => {
  it("parses a valid kit and drops empty optional text", () => {
    const kit = parseJobKit({
      kind: "magic-resume-job-kit",
      company: "示例科技",
      position: "高级后端工程师",
      jobDescription: "负责后端服务",
      greeting: "您好",
      followUp: " ",
      matchScore: 82,
      matchVerdict: "strong",
      strengths: ["TypeScript"],
      gaps: ["分布式经验"],
      resumeId: "resume-1",
    });
    expect(kit.kind).toBe("magic-resume-job-kit");
    expect(kit.schemaVersion).toBe(1);
    expect(kit.company).toBe("示例科技");
    expect(kit.followUp).toBeUndefined();
    expect(kit.matchScore).toBe(82);
  });

  it("rejects wrong kinds, missing required fields and invalid scores", () => {
    expect(() =>
      parseJobKit({ kind: "other", company: "A", position: "B" })
    ).toThrow(/Invalid job kit/);
    expect(() =>
      parseJobKit({ kind: "magic-resume-job-kit", company: "", position: "B" })
    ).toThrow(/Invalid job kit/);
    expect(() =>
      parseJobKit({
        kind: "magic-resume-job-kit",
        company: "A",
        position: "B",
        matchScore: 101,
      })
    ).toThrow(/Invalid job kit/);
    expect(() => parseJobKit("{bad json")).toThrow(/not valid JSON/);
  });
});
