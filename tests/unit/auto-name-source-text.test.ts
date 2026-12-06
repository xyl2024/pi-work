import { describe, expect, it } from "vitest";

import { buildAutoNameSourceText } from "@/lib/shared/auto-naming";

function skillBlock(name: string, body: string): string {
  return `<skill name="${name}" location="/skills/${name}/SKILL.md">\nReferences are relative to /skills/${name}.\n\n${body}\n</skill>`;
}

describe("buildAutoNameSourceText", () => {
  it("replaces one expanded skill block with a description of the invocation", () => {
    const raw = `${skillBlock("tdd", "Red, green, refactor.")}\n\n给我加个深色模式开关`;
    expect(buildAutoNameSourceText(raw)).toBe(
      "用户调用了 skill:tdd，并发出请求或提问：给我加个深色模式开关",
    );
  });

  it("joins several invoked skills into one list", () => {
    const raw = `${skillBlock("tdd", "Red.")}\n\n${skillBlock("code-review", "Review.")}\n\n顺手给我 review`;
    expect(buildAutoNameSourceText(raw)).toBe(
      "用户调用了 skill:tdd、skill:code-review，并发出请求或提问：顺手给我 review",
    );
  });

  it("drops the request clause when the user added nothing of their own", () => {
    expect(buildAutoNameSourceText(skillBlock("tdd", "Red."))).toBe("用户调用了 skill:tdd");
  });

  it("leaves an ordinary first message untouched", () => {
    expect(buildAutoNameSourceText("给侧边栏加个搜索框")).toBe("给侧边栏加个搜索框");
  });

  it("leaves an unexpanded command with an unknown skill untouched", () => {
    expect(buildAutoNameSourceText("/skill:missing 帮我看看")).toBe("/skill:missing 帮我看看");
  });

  it("tolerates surrounding whitespace around the block", () => {
    const raw = `  \n${skillBlock("tdd", "Red.")}\n\n  写测试  \n`;
    expect(buildAutoNameSourceText(raw)).toBe("用户调用了 skill:tdd，并发出请求或提问：写测试");
  });
});
