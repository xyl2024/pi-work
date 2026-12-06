import { describe, expect, it } from "vitest";
import { parseFrontmatter, setFrontmatterEntry } from "@/lib/shared/skill-frontmatter";

describe("parseFrontmatter", () => {
  it("reads name and description from a standard SKILL.md header", () => {
    const md = [
      "---",
      "name: pi-work-commit",
      `description: '当用户要求"提交当前改动"、"帮我 commit 一下"时使用。'`,
      "disable-model-invocation: true",
      "---",
      "",
      "# Commit",
    ].join("\n");
    expect(parseFrontmatter(md)).toEqual({
      name: "pi-work-commit",
      description: '当用户要求"提交当前改动"、"帮我 commit 一下"时使用。',
    });
  });
});

describe("setFrontmatterEntry", () => {
  it("removes the key when asked for null and keeps the rest of the file", () => {
    const md = [
      "---",
      "name: demo",
      "description: Demo skill",
      "disable-model-invocation: true",
      "---",
      "",
      "# Demo",
      "",
      "Body stays.",
      "",
    ].join("\n");
    expect(setFrontmatterEntry(md, "disable-model-invocation", null)).toBe(
      [
        "---",
        "name: demo",
        "description: Demo skill",
        "---",
        "",
        "# Demo",
        "",
        "Body stays.",
        "",
      ].join("\n"),
    );
  });

  it("adds the key to an existing header that lacks it", () => {
    const md = "---\nname: demo\ndescription: Demo skill\n---\n\n# Demo\n";
    expect(setFrontmatterEntry(md, "disable-model-invocation", true)).toBe(
      "---\nname: demo\ndescription: Demo skill\ndisable-model-invocation: true\n---\n\n# Demo\n",
    );
  });
});
