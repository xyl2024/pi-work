import { readFileSync } from "fs";

import { expandSkillCommands, type SkillSource } from "@/lib/shared/expand-skill-commands";
import { stripFrontmatter } from "@/lib/shared/skill-files";

export function expandMessageSkillCommands(text: string, skills: readonly SkillSource[]): string {
  return expandSkillCommands(text, (name) => {
    const skill = skills.find((candidate) => candidate.name === name);
    if (!skill) return null;
    try {
      return {
        filePath: skill.filePath,
        baseDir: skill.baseDir,
        body: stripFrontmatter(readFileSync(skill.filePath, "utf-8")).trim(),
      };
    } catch {
      return null;
    }
  });
}
