import { computeLineDiff } from "./line-diff";

export interface DiffDeletionZone {
  afterLineNumber: number;
  lines: string[];
}

export interface DiffDecorationPlan {
  addLineNumbers: number[];
  deletionZones: DiffDeletionZone[];
}

export function planDiffDecorations(
  baseText: string | null,
  currentText: string,
): DiffDecorationPlan {
  if (baseText === null) return { addLineNumbers: [], deletionZones: [] };

  const { addedLines, deletions } = computeLineDiff(baseText, currentText);
  const lineCount = currentText.length === 0 ? 0 : currentText.replace(/\r?\n$/, "").split("\n").length;

  return {
    addLineNumbers: addedLines.filter((lineNumber) => lineNumber >= 1 && lineNumber <= lineCount),
    deletionZones: deletions.map((deletion) => ({
      afterLineNumber: Math.min(Math.max(deletion.anchor, 0), lineCount),
      lines: deletion.lines,
    })),
  };
}
