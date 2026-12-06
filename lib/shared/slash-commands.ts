export interface SlashResource {
  source: "skill" | "action";
  name: string;
  command: string;
  description: string;
  path: string;
}

export function getSlashQuery(value: string, cursor: number): { start: number; query: string } | null {
  if (cursor === 0) return null;
  const beforeCursor = value.slice(0, cursor);
  const match = beforeCursor.match(/\/([^\s/]*)$/);
  if (!match) return null;
  const start = match.index!;
  if (start >= 2 && value.slice(start - 2, start + 1) === "://") return null;
  return {
    start,
    query: match[1],
  };
}

export function rankSlashResources(resources: readonly SlashResource[], query: string): SlashResource[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...resources];

  const ranked: { item: SlashResource; score: number; order: number }[] = [];
  resources.forEach((item, order) => {
    const score = slashMatchScore(item, q);
    if (score !== null) ranked.push({ item, score, order });
  });

  ranked.sort(
    (a, b) =>
      a.score - b.score ||
      a.item.command.length - b.item.command.length ||
      a.order - b.order,
  );
  return ranked.map((entry) => entry.item);
}

function slashMatchScore(item: SlashResource, q: string): number | null {
  const command = item.command.toLowerCase();
  const name = item.name.toLowerCase();
  const commandIndex = command.indexOf(q);

  if (commandIndex === 0) return 0;
  if (name.startsWith(q)) return 1;
  if (commandIndex > 0) {
    const separator = command[commandIndex - 1];
    return /[^a-z0-9]/.test(separator) ? 2 : 3;
  }
  if (name.includes(q)) return 3;
  if (item.description.toLowerCase().includes(q)) return 4;
  return null;
}

export function formatSkillMessage(items: readonly SlashResource[], argsString = ""): string {
  const commands = uniqueByCommand(items).map((item) => `/skill:${item.name}`);
  const args = argsString.trim();
  return args ? [...commands, args].join(" ") : commands.join(" ");
}

export function parseSlashPrefix(
  message: string,
  resources: readonly SlashResource[],
): { items: SlashResource[]; args: string } | null {
  const text = message.trimStart();
  const items: SlashResource[] = [];
  let rest = text;

  while (rest.startsWith("/")) {
    const token = rest.slice(1).match(/^[^\s]+/)?.[0];
    if (!token) break;
    const item = resources.find((resource) => resource.command === token);
    if (!item) break;
    if (!items.some((picked) => picked.command === item.command)) items.push(item);
    rest = rest.slice(token.length + 1).trimStart();
  }

  return items.length > 0 ? { items, args: rest.trim() } : null;
}

function uniqueByCommand(items: readonly SlashResource[]): SlashResource[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.command)) return false;
    seen.add(item.command);
    return true;
  });
}
