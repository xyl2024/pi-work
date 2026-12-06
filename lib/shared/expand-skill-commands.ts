import { parseSkillCommands } from "./skill-block";

export interface SkillContent {
  filePath: string;
  baseDir: string;
  body: string;
}

export interface SkillSource {
  name: string;
  filePath: string;
  baseDir: string;
}

export function expandSkillCommands(
  text: string,
  loadSkill: (name: string) => SkillContent | null,
): string {
  const parsed = parseSkillCommands(text);
  if (!parsed) return text;

  const blocks: string[] = [];
  const unresolved: string[] = [];
  for (const name of parsed.names) {
    const skill = loadSkill(name);
    if (!skill) {
      unresolved.push(`/skill:${name}`);
      continue;
    }
    blocks.push(
      `<skill name="${name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${skill.body}\n</skill>`,
    );
  }

  const parts = [...unresolved, ...blocks];
  if (parsed.userMessage) parts.push(parsed.userMessage);
  return parts.join("\n\n");
}
