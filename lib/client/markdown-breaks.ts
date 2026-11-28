const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})/;
const HARD_BREAK = "  ";

export function hardenSoftBreaks(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let fence: string | null = null;
  const out = lines.map((line) => {
    const fenceMatch = FENCE_LINE.exec(line);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      if (fence === null) fence = char;
      else if (char === fence) fence = null;
      return line;
    }
    if (fence !== null || line.trim() === "" || line.endsWith(HARD_BREAK)) return line;
    return `${line}${HARD_BREAK}`;
  });
  return out.join("\n");
}
