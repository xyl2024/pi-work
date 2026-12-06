import { computeLineDiff, splitLines } from "./line-diff";

export interface DiffDeletionZone {
  afterLineNumber: number;
  gutterLine: number;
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
  const lineCount = splitLines(currentText).length;

  return {
    addLineNumbers: addedLines.filter((lineNumber) => lineNumber >= 1 && lineNumber <= lineCount),
    deletionZones: deletions.map((deletion) => {
      const afterLineNumber = Math.min(Math.max(deletion.anchor, 0), lineCount);
      return {
        afterLineNumber,
        gutterLine: Math.max(afterLineNumber, 1),
        lines: deletion.lines,
      };
    }),
  };
}
