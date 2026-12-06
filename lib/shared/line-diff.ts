export interface LineDiffDeletion {
  anchor: number;
  lines: string[];
}

export interface LineDiffResult {
  addedLines: number[];
  deletions: LineDiffDeletion[];
}

export const LINE_DIFF_MAX_CELLS = 4_000_000;

const emptyResult = (): LineDiffResult => ({ addedLines: [], deletions: [] });

export function splitLines(text: string): string[] {
  const lines = text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function lcsTable(base: string[], current: string[]): Int32Array {
  const width = current.length + 1;
  const table = new Int32Array((base.length + 1) * width);
  for (let i = base.length - 1; i >= 0; i -= 1) {
    for (let j = current.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        base[i] === current[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  return table;
}

export function computeLineDiff(baseText: string, currentText: string): LineDiffResult {
  const base = splitLines(baseText);
  const current = splitLines(currentText);

  let prefix = 0;
  while (prefix < base.length && prefix < current.length && base[prefix] === current[prefix]) {
    prefix += 1;
  }

  let baseEnd = base.length;
  let currentEnd = current.length;
  while (
    baseEnd > prefix &&
    currentEnd > prefix &&
    base[baseEnd - 1] === current[currentEnd - 1]
  ) {
    baseEnd -= 1;
    currentEnd -= 1;
  }

  const baseMiddle = base.slice(prefix, baseEnd);
  const currentMiddle = current.slice(prefix, currentEnd);

  if (baseMiddle.length === 0 && currentMiddle.length === 0) return emptyResult();

  if ((baseMiddle.length + 1) * (currentMiddle.length + 1) > LINE_DIFF_MAX_CELLS) {
    return emptyResult();
  }

  const width = currentMiddle.length + 1;
  const table = lcsTable(baseMiddle, currentMiddle);
  const addedLines: number[] = [];
  const deletions: LineDiffDeletion[] = [];
  let anchor = prefix;
  let deleted: string[] = [];
  let i = 0;
  let j = 0;

  const flushDeletion = () => {
    if (deleted.length === 0) return;
    deletions.push({ anchor, lines: deleted });
    deleted = [];
  };

  while (i < baseMiddle.length || j < currentMiddle.length) {
    if (
      i < baseMiddle.length &&
      j < currentMiddle.length &&
      baseMiddle[i] === currentMiddle[j]
    ) {
      flushDeletion();
      i += 1;
      j += 1;
      anchor = prefix + j;
      continue;
    }

    const dropBase = i < baseMiddle.length ? table[(i + 1) * width + j] : -1;
    const takeCurrent = j < currentMiddle.length ? table[i * width + j + 1] : -1;

    if (i < baseMiddle.length && dropBase >= takeCurrent) {
      deleted.push(baseMiddle[i]);
      i += 1;
      continue;
    }

    flushDeletion();
    j += 1;
    addedLines.push(prefix + j);
    anchor = prefix + j;
  }

  flushDeletion();
  return { addedLines, deletions };
}
