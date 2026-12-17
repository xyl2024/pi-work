import type { LoadSkillsResult, Skill } from "@earendil-works/pi-coding-agent";
import { loadPiWorkSkillsSafety } from "../pi-work-skills";

export type PiWorkSkillsPolicy = {
  enabled: boolean;
  disabledSkillPaths: ReadonlySet<string>;
};

export function resolvePiWorkSkillsPolicy(input: {
  systemPromptPrefix: string | null | undefined;
  systemPromptOverride: string | null | undefined;
  disabledSkillPaths: ReadonlySet<string>;
}): PiWorkSkillsPolicy {
  return {
    enabled: !input.systemPromptPrefix && !input.systemPromptOverride,
    disabledSkillPaths: input.disabledSkillPaths,
  };
}

export function applyPiWorkSkillsPolicy(base: LoadSkillsResult, policy: PiWorkSkillsPolicy): LoadSkillsResult {
  if (!policy.enabled) return { ...base, skills: [] };
  const isEnabled = (skill: Skill) => !policy.disabledSkillPaths.has(skill.filePath);
  return {
    ...base,
    skills: [...base.skills.filter(isEnabled), ...loadPiWorkSkillsSafety()].filter(isEnabled),
  };
}
