import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Skill } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { filterPiWorkSkills } from "@/lib/server/system-prompt/skills";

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

describe("system prompt skills filtering", () => {
  it("merges pi-work skills and drops disabled paths", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-work-skills-policy-"));
    created.push(dir);
    process.env.PI_WORK_DATA_DIR = dir;
    const piWorkSkillPath = writePiWorkSkill(dir, "demo");
    const disabledPath = "/base/disabled/SKILL.md";

    const skills = filterPiWorkSkills(
      [skill("base", "/base/SKILL.md"), skill("disabled", disabledPath)],
      new Set([disabledPath]),
    );

    expect(skills.map((item) => item.name)).toEqual(["base", "demo"]);
    expect(skills.find((item) => item.name === "demo")?.filePath).toBe(piWorkSkillPath);
  });

  it("filters disabled pi-work skills too", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-work-skills-policy-"));
    created.push(dir);
    process.env.PI_WORK_DATA_DIR = dir;
    const piWorkSkillPath = writePiWorkSkill(dir, "demo");

    expect(filterPiWorkSkills([], new Set([piWorkSkillPath]))).toEqual([]);
  });
});
