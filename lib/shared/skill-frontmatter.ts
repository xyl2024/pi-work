import { dump, load } from "js-yaml";

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const FRONTMATTER_BLOCK = /^---(\r?\n)([\s\S]*?)\r?\n---(\r?\n)?/;

export interface SkillFrontmatterMeta {
  name: string | null;
  description: string | null;
}

function frontmatterSource(md: string): string | null {
  const match = FRONTMATTER.exec(md);
  return match ? match[1] : null;
}

export function parseFrontmatter(md: string): SkillFrontmatterMeta {
  const source = frontmatterSource(md);
  const empty: SkillFrontmatterMeta = { name: null, description: null };
  if (source === null) return empty;

  let data: unknown;
  try {
    data = load(source);
  } catch {
    return empty;
  }
  if (data === null || typeof data !== "object") return empty;

  const record = data as Record<string, unknown>;
  const text = (value: unknown): string | null =>
    typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

  return { name: text(record.name), description: text(record.description) };
}

function isTopLevel(line: string): boolean {
  return line.length > 0 && !/^\s/.test(line);
}

function isKeyLine(line: string, key: string): boolean {
  return isTopLevel(line) && line.slice(0, key.length) === key && /^\s*:/.test(line.slice(key.length));
}

function formatEntry(key: string, value: string | boolean): string {
  return `${key}: ${dump(value, { lineWidth: -1 }).trimEnd()}`;
}

export function setFrontmatterEntry(md: string, key: string, value: string | boolean | null): string {
  const match = FRONTMATTER_BLOCK.exec(md);
  if (!match) {
    if (value === null) return md;
    return `---\n${formatEntry(key, value)}\n---\n\n${md}`;
  }

  const eol = match[1];
  const lines = match[2].split(/\r?\n/);
  const kept: string[] = [];
  let found = false;

  for (let index = 0; index < lines.length; index++) {
    if (!isKeyLine(lines[index], key)) {
      kept.push(lines[index]);
      continue;
    }
    found = true;
    let next = index + 1;
    while (next < lines.length && !isTopLevel(lines[next])) next++;
    if (value !== null) kept.push(formatEntry(key, value));
    index = next - 1;
  }

  if (!found && value !== null) {
    const trailing = kept.length > 0 && kept[kept.length - 1] === "" ? kept.pop() : undefined;
    kept.push(formatEntry(key, value));
    if (trailing !== undefined) kept.push(trailing);
  }

  const head = `---${eol}${kept.join(eol)}${eol}---${match[3] ?? ""}`;
  return head + md.slice(match[0].length);
}
