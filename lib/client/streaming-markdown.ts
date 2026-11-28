const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;

export function closeOpenFence(text: string): string {
  let open: { char: string; length: number } | null = null;

  for (const line of text.split("\n")) {
    const match = FENCE_LINE.exec(line);
    if (!match) continue;
    const fence = match[1];
    const char = fence[0];
    if (!open) {
      open = { char, length: fence.length };
    } else if (char === open.char && fence.length >= open.length) {
      open = null;
    }
  }

  if (!open) return text;
  const closing = open.char.repeat(open.length);
  return text.endsWith("\n") ? `${text}${closing}` : `${text}\n${closing}`;
}
