export interface ParsedSkillBlock {
  name: string;
  location: string;
  content: string;
}

const SKILL_COMMAND_RE = /^\/skill:([^\s]+)(?: |$)/;
const SKILL_BLOCK_RE = /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>/;

export function parseSkillCommands(
  text: string,
): { names: string[]; userMessage?: string } | null {
  const names: string[] = [];
  let rest = text;

  while (rest) {
    const match = rest.match(SKILL_COMMAND_RE);
    if (!match) break;
    if (!names.includes(match[1])) names.push(match[1]);
    rest = rest.slice(match[0].length).trimStart();
  }

  if (names.length === 0) return null;
  return { names, userMessage: rest.trim() || undefined };
}

export function parseSkillBlocks(
  text: string,
): { skills: ParsedSkillBlock[]; userMessage?: string } | null {
  const skills: ParsedSkillBlock[] = [];
  let rest = text;

  while (rest.startsWith("<skill ")) {
    const match = rest.match(SKILL_BLOCK_RE);
    if (!match) break;
    skills.push({ name: match[1], location: match[2], content: match[3] });
    rest = rest.slice(match[0].length).replace(/^\n\n/, "");
  }

  if (skills.length === 0) return null;
  return { skills, userMessage: rest.trim() || undefined };
}
