import {
  buildSystemPromptSnapshot,
  diffSystemPromptSnapshotSegments,
  snapshotSegmentRef,
  type SystemPromptSegmentChange,
  type SystemPromptSnapshotSegment,
} from "../../shared/system-prompt-segments";
import {
  buildSystemPromptChangeEntryData,
  type SystemPromptChangeChannel,
  type SystemPromptChangeEntryData,
} from "../../shared/system-prompt-change";
import { translateSystemPrompt } from "../system-prompt-i18n";
import type { SystemPromptRenderedSegment } from "./renderer";

const baselines = new Map<string, SystemPromptSnapshotSegment[]>();

export function forgetSystemPromptChangeBaseline(sessionId: string): void {
  baselines.delete(sessionId);
}

function snapshotSystemPromptForChange(
  finalSystemPrompt: string,
  structured: readonly SystemPromptRenderedSegment[],
  language: "en" | "zh",
): SystemPromptSnapshotSegment[] {
  return buildSystemPromptSnapshot(
    finalSystemPrompt,
    structured.map((segment) => ({
      id: segment.id,
      ...(segment.labelKey !== undefined ? { labelKey: segment.labelKey } : {}),
      ...(segment.label !== undefined ? { label: segment.label } : {}),
      mono: segment.mono,
      ...(segment.injection ? { injection: true } : {}),
      text: segment.translate === false ? segment.text : translateSystemPrompt(segment.text, language),
    })),
  );
}

function decideSystemPromptChange(input: {
  previous: readonly SystemPromptSnapshotSegment[] | undefined;
  current: readonly SystemPromptSnapshotSegment[];
  channel: SystemPromptChangeChannel;
  hasExistingEntry: boolean;
  historicalPrompt?: string | null;
  systemPrompt: string;
}): { entry: SystemPromptChangeEntryData | null; baseline: SystemPromptSnapshotSegment[] } {
  const { previous, current, channel, hasExistingEntry, historicalPrompt, systemPrompt } = input;
  if (previous === undefined) {
    if (hasExistingEntry) return { entry: null, baseline: [...current] };
    if (historicalPrompt && historicalPrompt.trim()) {
      const changes = diffSystemPromptSnapshotSegments(buildSystemPromptSnapshot(historicalPrompt), current);
      return {
        entry: changes.length > 0 ? buildSystemPromptChangeEntryData(channel, false, changes, systemPrompt) : null,
        baseline: [...current],
      };
    }
    const segments: SystemPromptSegmentChange[] = current.map((segment) => ({
      ...snapshotSegmentRef(segment),
      status: "added",
    }));
    return { entry: buildSystemPromptChangeEntryData(channel, true, segments, systemPrompt), baseline: [...current] };
  }
  const changes = diffSystemPromptSnapshotSegments(previous, current);
  return {
    entry: changes.length > 0 ? buildSystemPromptChangeEntryData(channel, false, changes, systemPrompt) : null,
    baseline: [...current],
  };
}

export function detectSystemPromptChange(input: {
  sessionId: string;
  channel: SystemPromptChangeChannel;
  language: "en" | "zh";
  finalSystemPrompt: string;
  structured: readonly SystemPromptRenderedSegment[];
  hasExistingEntry: () => boolean;
  historicalPrompt?: () => string | null;
}): SystemPromptChangeEntryData | null {
  const current = snapshotSystemPromptForChange(input.finalSystemPrompt, input.structured, input.language);
  const previous = baselines.get(input.sessionId);
  const hasExistingEntry = previous === undefined ? input.hasExistingEntry() : false;
  const historicalPrompt = previous === undefined && !hasExistingEntry ? (input.historicalPrompt?.() ?? null) : null;
  const { entry, baseline } = decideSystemPromptChange({
    previous,
    current,
    channel: input.channel,
    hasExistingEntry,
    historicalPrompt,
    systemPrompt: input.finalSystemPrompt,
  });
  baselines.set(input.sessionId, baseline);
  return entry;
}
