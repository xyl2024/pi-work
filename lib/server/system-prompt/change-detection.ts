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

interface PromptBaseline {
  segments: SystemPromptSnapshotSegment[];
  texts: Map<string, string>;
}

const baselines = new Map<string, PromptBaseline>();

export function forgetSystemPromptChangeBaseline(sessionId: string): void {
  baselines.delete(sessionId);
}

function snapshotSystemPromptForChange(
  finalSystemPrompt: string,
  structured: readonly SystemPromptRenderedSegment[],
  language: "en" | "zh",
): PromptBaseline {
  const texts = new Map<string, string>();
  const segments = buildSystemPromptSnapshot(
    finalSystemPrompt,
    structured.map((segment) => {
      const text = segment.translate === false ? segment.text : translateSystemPrompt(segment.text, language);
      texts.set(segment.id, text);
      return {
        id: segment.id,
        ...(segment.labelKey !== undefined ? { labelKey: segment.labelKey } : {}),
        ...(segment.label !== undefined ? { label: segment.label } : {}),
        mono: segment.mono,
        ...(segment.injection ? { injection: true } : {}),
        text,
      };
    }),
  );
  for (const segment of segments) {
    if (!texts.has(segment.id)) texts.set(segment.id, segment.text);
  }
  return { segments, texts };
}

function promptBaseline(prompt: string): PromptBaseline {
  const segments = buildSystemPromptSnapshot(prompt);
  return { segments, texts: new Map(segments.map((segment) => [segment.id, segment.text])) };
}

function batchTextsFor(
  changes: readonly SystemPromptSegmentChange[],
  before: PromptBaseline,
  after: PromptBaseline,
): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const change of changes) {
    const text = change.status === "removed" ? before.texts.get(change.id) : after.texts.get(change.id);
    if (text !== undefined) texts[change.id] = text;
  }
  return texts;
}

function decideSystemPromptChange(input: {
  previous: PromptBaseline | undefined;
  current: PromptBaseline;
  channel: SystemPromptChangeChannel;
  hasExistingEntry: boolean;
  historicalPrompt?: string | null;
  systemPrompt: string;
}): { entry: SystemPromptChangeEntryData | null; baseline: PromptBaseline } {
  const { previous, current, channel, hasExistingEntry, historicalPrompt, systemPrompt } = input;
  if (previous === undefined) {
    if (hasExistingEntry) return { entry: null, baseline: current };
    if (historicalPrompt && historicalPrompt.trim()) {
      const historical = promptBaseline(historicalPrompt);
      const changes = diffSystemPromptSnapshotSegments(historical.segments, current.segments);
      return {
        entry:
          changes.length > 0
            ? buildSystemPromptChangeEntryData(
                channel,
                false,
                changes,
                systemPrompt,
                batchTextsFor(changes, historical, current),
              )
            : null,
        baseline: current,
      };
    }
    const segments: SystemPromptSegmentChange[] = current.segments.map((segment) => ({
      ...snapshotSegmentRef(segment),
      status: "added",
    }));
    return {
      entry: buildSystemPromptChangeEntryData(
        channel,
        true,
        segments,
        systemPrompt,
        batchTextsFor(segments, { segments: [], texts: new Map() }, current),
      ),
      baseline: current,
    };
  }
  const changes = diffSystemPromptSnapshotSegments(previous.segments, current.segments);
  return {
    entry:
      changes.length > 0
        ? buildSystemPromptChangeEntryData(
            channel,
            false,
            changes,
            systemPrompt,
            batchTextsFor(changes, previous, current),
          )
        : null,
    baseline: current,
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
  const existing = baselines.get(input.sessionId);
  const hasExistingEntry = existing === undefined ? input.hasExistingEntry() : false;
  const historicalPrompt = existing === undefined && !hasExistingEntry ? (input.historicalPrompt?.() ?? null) : null;
  const { entry, baseline } = decideSystemPromptChange({
    previous: existing,
    current,
    channel: input.channel,
    hasExistingEntry,
    historicalPrompt,
    systemPrompt: input.finalSystemPrompt,
  });
  baselines.set(input.sessionId, baseline);
  return entry;
}
