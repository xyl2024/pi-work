import { describe, expect, it } from "vitest";

import { expandSkillCommands, type SkillContent } from "@/lib/shared/expand-skill-commands";

function library(entries: Record<string, string>): (name: string) => SkillContent | null {
  return (name) => {
    const body = entries[name];
    if (body === undefined) return null;
    return { filePath: `/skills/${name}/SKILL.md`, baseDir: `/skills/${name}`, body };
  };
}

describe("expandSkillCommands", () => {
  it("expands one command into the same block shape the agent reads", () => {
    expect(expandSkillCommands("/skill:tdd 写测试", library({ tdd: "Red-green." }))).toBe(
      `<skill name="tdd" location="/skills/tdd/SKILL.md">\nReferences are relative to /skills/tdd.\n\nRed-green.\n</skill>\n\n写测试`,
    );
  });

  it("expands several commands into several blocks followed by the user text", () => {
    const text = "/skill:tdd /skill:design 一起做";
    expect(expandSkillCommands(text, library({ tdd: "Red.", design: "Deep." }))).toBe(
      `<skill name="tdd" location="/skills/tdd/SKILL.md">\nReferences are relative to /skills/tdd.\n\nRed.\n</skill>\n\n` +
        `<skill name="design" location="/skills/design/SKILL.md">\nReferences are relative to /skills/design.\n\nDeep.\n</skill>\n\n一起做`,
    );
  });

  it("expands a repeated skill only once", () => {
    const expanded = expandSkillCommands("/skill:tdd /skill:tdd 修复", library({ tdd: "Red." }));
    expect(expanded.match(/<skill /g)).toHaveLength(1);
    expect(expanded.endsWith("修复")).toBe(true);
  });

  it("leaves an unknown skill as written", () => {
    expect(expandSkillCommands("/skill:missing 你好", library({}))).toBe("/skill:missing\n\n你好");
  });

  it("returns text without commands untouched", () => {
    expect(expandSkillCommands("普通消息", library({}))).toBe("普通消息");
  });
});
