import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LoadSkillsResult, Skill } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { applyPiWorkSkillsPolicy, resolvePiWorkSkillsPolicy } from "@/lib/server/system-prompt/skills";

const created: string[] = [];

afterEach(() => {
  delete process.env.PI_WORK_DATA_DIR;
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function skill(name: string, filePath: string): Skill {
  return {
    name,
    description: `${name} description`,
    filePath,
    baseDir: filePath,
    sourceInfo: { source: "user", scope: "user" },
    disableModelInvocation: false,
  } as Skill;
}

function writePiWorkSkill(dir: string, name: string): string {
  const skillDir = join(dir, "skills", name);
  mkdirSync(skillDir, { recursive: true });
  const filePath = join(skillDir, "SKILL.md");
  writeFileSync(filePath, `---\nname: ${name}\ndescription: ${name} description\n---\nBody\n`);
  return filePath;
}

function baseResult(skills: Skill[]): LoadSkillsResult {
  return { skills, diagnostics: [] };
}

describe("system prompt skills policy", () => {
  it("disables skills on prefix and override channels and clears the base list", () => {
    const disabled = resolvePiWorkSkillsPolicy({
      systemPromptPrefix: "PREFIX",
      systemPromptOverride: null,
      disabledSkillPaths: new Set(),
    });
    const override = resolvePiWorkSkillsPolicy({
      systemPromptPrefix: null,
      systemPromptOverride: "OVERRIDE",
      disabledSkillPaths: new Set(),
    });

    expect(disabled.enabled).toBe(false);
    expect(override.enabled).toBe(false);
    expect(applyPiWorkSkillsPolicy(baseResult([skill("base", "/base/SKILL.md")]), disabled).skills).toEqual([]);
  });

  it("merges pi-work skills and drops disabled paths on the default channel", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-work-skills-policy-"));
    created.push(dir);
    process.env.PI_WORK_DATA_DIR = dir;
    const piWorkSkillPath = writePiWorkSkill(dir, "demo");
    const disabledPath = "/base/disabled/SKILL.md";
    const policy = resolvePiWorkSkillsPolicy({
      systemPromptPrefix: null,
      systemPromptOverride: null,
      disabledSkillPaths: new Set([disabledPath]),
    });

    expect(policy.enabled).toBe(true);
    const result = applyPiWorkSkillsPolicy(
      baseResult([skill("base", "/base/SKILL.md"), skill("disabled", disabledPath)]),
      policy,
    );

    expect(result.skills.map((item) => item.name)).toEqual(["base", "demo"]);
    expect(result.skills.find((item) => item.name === "demo")?.filePath).toBe(piWorkSkillPath);
  });
});
