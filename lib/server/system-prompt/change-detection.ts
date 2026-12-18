import {
  buildSystemPromptSnapshot,
  diffSystemPromptSnapshotSegments,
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

export function snapshotSystemPromptForChange(
  finalSystemPrompt: string,
  structured: readonly SystemPromptRenderedSegment[],
  language: "en" | "zh",
): SystemPromptSnapshotSegment[] {
  return buildSystemPromptSnapshot(
    finalSystemPrompt,
    structured.map((segment) => ({
      id: segment.id,
      labelKey: segment.labelKey,
      mono: segment.mono,
      text: segment.translate === false ? segment.text : translateSystemPrompt(segment.text, language),
    })),
  );
}

export function decideSystemPromptChange(input: {
  previous: readonly SystemPromptSnapshotSegment[] | undefined;
  current: readonly SystemPromptSnapshotSegment[];
  channel: SystemPromptChangeChannel;
  hasExistingEntry: boolean;
  systemPrompt: string;
}): { entry: SystemPromptChangeEntryData | null; baseline: SystemPromptSnapshotSegment[] } {
  const { previous, current, channel, hasExistingEntry, systemPrompt } = input;
  if (previous === undefined) {
    if (hasExistingEntry) return { entry: null, baseline: [...current] };
    const segments: SystemPromptSegmentChange[] = current.map((segment) => ({
      id: segment.id,
      labelKey: segment.labelKey,
      mono: segment.mono,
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
}): SystemPromptChangeEntryData | null {
  const current = snapshotSystemPromptForChange(input.finalSystemPrompt, input.structured, input.language);
  const previous = baselines.get(input.sessionId);
  const { entry, baseline } = decideSystemPromptChange({
    previous,
    current,
    channel: input.channel,
    hasExistingEntry: previous === undefined ? input.hasExistingEntry() : false,
    systemPrompt: input.finalSystemPrompt,
  });
  baselines.set(input.sessionId, baseline);
  return entry;
}
