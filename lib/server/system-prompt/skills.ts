import type { Skill } from "@earendil-works/pi-coding-agent";
import { loadPiWorkSkillsSafety } from "../pi-work-skills";

export function filterPiWorkSkills(base: readonly Skill[], disabledSkillPaths: ReadonlySet<string>): Skill[] {
  const isEnabled = (skill: Skill) => !disabledSkillPaths.has(skill.filePath);
  return [...base.filter(isEnabled), ...loadPiWorkSkillsSafety()].filter(isEnabled);
}
