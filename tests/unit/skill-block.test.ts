import { describe, expect, it } from "vitest";

import { parseSkillBlocks, parseSkillCommands } from "@/lib/shared/skill-block";

const block = (name: string, location: string, body: string, tail?: string) =>
  `<skill name="${name}" location="${location}">\nReferences are relative to /base.\n\n${body}\n</skill>` +
  (tail !== undefined ? `\n\n${tail}` : "");

describe("parseSkillCommands", () => {
  it("recognizes a skill immediately, preserving multiline user arguments", () => {
    expect(parseSkillCommands("/skill:tdd")).toEqual({ names: ["tdd"], userMessage: undefined });
    expect(parseSkillCommands("/skill:tdd fix this\nwith tests ")).toEqual({
      names: ["tdd"],
      userMessage: "fix this\nwith tests",
    });
  });

  it("recognizes every leading command and keeps the rest as the user message", () => {
    expect(parseSkillCommands("/skill:tdd /skill:codebase-design 设计模块")).toEqual({
      names: ["tdd", "codebase-design"],
      userMessage: "设计模块",
    });
  });

  it("keeps a command repeated in the text only once", () => {
    expect(parseSkillCommands("/skill:tdd /skill:tdd fix")).toEqual({
      names: ["tdd"],
      userMessage: "fix",
    });
  });

  it("stops at the first token, so a later command stays in the user message", () => {
    expect(parseSkillCommands("/skill:tdd 先看这个 /skill:codebase-design")).toEqual({
      names: ["tdd"],
      userMessage: "先看这个 /skill:codebase-design",
    });
  });

  it.each([
    "",
    "ordinary text",
    "/skill:",
    "/skills:tdd",
    "use /skill:tdd",
    "/other tdd",
    " /skill:tdd",
    "/skill:tdd\narguments",
    "/skill:tdd\targuments",
  ])("does not treat %s as a skill invocation", (text) => expect(parseSkillCommands(text)).toBeNull());
});

describe("parseSkillBlocks", () => {
  it("命中无附加文字的技能块", () => {
    const text = block("tdd", "/skills/tdd/SKILL.md", "Red-green-refactor.");
    expect(parseSkillBlocks(text)).toEqual({
      skills: [
        {
          name: "tdd",
          location: "/skills/tdd/SKILL.md",
          content: "References are relative to /base.\n\nRed-green-refactor.",
        },
      ],
      userMessage: undefined,
    });
  });

  it("命中带用户附加文字的技能块", () => {
    const text = block("tdd", "/skills/tdd/SKILL.md", "Body.", "请帮我写一个测试");
    expect(parseSkillBlocks(text)?.userMessage).toBe("请帮我写一个测试");
  });

  it("附加文字保留内部换行", () => {
    const text = block("tdd", "/s/SKILL.md", "Body.", "第一行\n第二行");
    expect(parseSkillBlocks(text)?.userMessage).toBe("第一行\n第二行");
  });

  it("按顺序解析多个技能块，用户文字挂在最后", () => {
    const text = `${block("tdd", "/s/tdd/SKILL.md", "Red.")}\n\n${block("design", "/s/design/SKILL.md", "Deep.")}\n\n一起做`;
    expect(parseSkillBlocks(text)).toEqual({
      skills: [
        { name: "tdd", location: "/s/tdd/SKILL.md", content: "References are relative to /base.\n\nRed." },
        { name: "design", location: "/s/design/SKILL.md", content: "References are relative to /base.\n\nDeep." },
      ],
      userMessage: "一起做",
    });
  });

  it("普通文本与未展开的 /skill 原文都返回 null", () => {
    expect(parseSkillBlocks("你好")).toBeNull();
    expect(parseSkillBlocks("/skill:tdd 请帮我写一个测试")).toBeNull();
    expect(parseSkillBlocks("")).toBeNull();
  });

  it("块前有额外文本时不算技能块（必须整条占据消息）", () => {
    const text = `前缀\n${block("tdd", "/s/SKILL.md", "Body.")}`;
    expect(parseSkillBlocks(text)).toBeNull();
  });
});
