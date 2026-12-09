import type { CwdEmojiOption } from "@/components/files/cwd-emoji-list";

export function filterCwdIconNames(names: readonly string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...names];
  return names.filter((name) => name.toLowerCase().includes(q));
}

export function filterCwdEmoji(
  options: readonly CwdEmojiOption[],
  query: string,
): CwdEmojiOption[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const out: CwdEmojiOption[] = [];
  for (const option of options) {
    if (q && !option.label.toLowerCase().includes(q)) continue;
    if (seen.has(option.emoji)) continue;
    seen.add(option.emoji);
    out.push(option);
  }
  return out;
}
