import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";

import { expandMessageSkillCommands } from "@/lib/server/expand-message-skill-commands";
import type { Skill } from "@/lib/shared/skills";

const created: string[] = [];

function skill(name: string, body: string): Skill {
  const dir = mkdtempSync(join(tmpdir(), "pi-work-skill-"));
  created.push(dir);
  const filePath = join(dir, "SKILL.md");
  writeFileSync(filePath, `---\nname: ${name}\ndescription: Demo\n---\n\n${body}\n`);
  return {
    name,
    description: "Demo",
    filePath,
    baseDir: dir,
    disableModelInvocation: false,
    sourceInfo: {},
  };
}

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("expandMessageSkillCommands", () => {
  it("reads each skill file and strips its frontmatter", () => {
    const tdd = skill("tdd", "Red-green-refactor.");
    const design = skill("design", "Deep modules.");

    const expanded = expandMessageSkillCommands("/skill:tdd /skill:design 帮我", [tdd, design]);

    expect(expanded).toContain(`<skill name="tdd" location="${tdd.filePath}">`);
    expect(expanded).toContain(`References are relative to ${tdd.baseDir}.`);
    expect(expanded).toContain("Red-green-refactor.");
    expect(expanded).toContain(`<skill name="design" location="${design.filePath}">`);
    expect(expanded).not.toContain("description: Demo");
    expect(expanded.endsWith("\n\n帮我")).toBe(true);
  });

  it("expands a skill picked twice only once", () => {
    const tdd = skill("tdd", "Red.");
    const expanded = expandMessageSkillCommands("/skill:tdd /skill:tdd 修复", [tdd]);
    expect(expanded.match(/<skill /g)).toHaveLength(1);
  });

  it("keeps a command whose skill is not loaded as written", () => {
    expect(expandMessageSkillCommands("/skill:gone 你好", [])).toBe("/skill:gone\n\n你好");
  });
});
