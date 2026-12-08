import type { AgentMessage } from "./types";

export const TRANSCRIPT_WINDOW_BATCH_SIZE = 60;

export const TRANSCRIPT_WINDOW_PREPEND_TRIGGER_PX = 200;

export interface TranscriptWindow {
  readonly startVisibleIndex: number;
  readonly endVisibleIndex: number;
  readonly itemCount: number;
  readonly canPrepend: boolean;
}

export interface TranscriptWindowInput {
  readonly visibleCount: number;
  readonly turnStartVisibleIndices: readonly number[];
  readonly windowStartVisibleIndex: number | null;
  readonly batchSize?: number;
}

const EMPTY_WINDOW: TranscriptWindow = {
  startVisibleIndex: 0,
  endVisibleIndex: -1,
  itemCount: 0,
  canPrepend: false,
};

export function turnStartVisibleIndices(
  messages: readonly AgentMessage[],
  visibleIndexOfSession: (sessionIndex: number) => number,
): readonly number[] {
  if (messages.length === 0) return [];
  const starts = [0];
  for (let sessionIndex = 0; sessionIndex < messages.length; sessionIndex++) {
    if (messages[sessionIndex].role !== "user") continue;
    const visibleIndex = visibleIndexOfSession(sessionIndex);
    if (visibleIndex !== starts[starts.length - 1]) starts.push(visibleIndex);
  }
  return starts;
}

function snapToTurnStart(turnStartVisibleIndices: readonly number[], target: number): number {
  const boundedTarget = Math.max(0, target);
  let snapped = 0;
  for (const turnStart of turnStartVisibleIndices) {
    if (turnStart > boundedTarget) break;
    snapped = turnStart;
  }
  return Math.min(snapped, boundedTarget);
}

function batchOf(batchSize: number | undefined): number {
  return Math.max(1, Math.trunc(batchSize ?? TRANSCRIPT_WINDOW_BATCH_SIZE));
}

export function resolveTranscriptWindow(input: TranscriptWindowInput): TranscriptWindow {
  const visibleCount = Math.max(0, Math.trunc(input.visibleCount));
  if (visibleCount === 0) return EMPTY_WINDOW;

  const lastVisibleIndex = visibleCount - 1;
  const currentStart =
    input.windowStartVisibleIndex === null
      ? null
      : Math.min(Math.max(0, Math.trunc(input.windowStartVisibleIndex)), lastVisibleIndex);
  const target = (currentStart ?? visibleCount) - batchOf(input.batchSize);
  const startVisibleIndex = snapToTurnStart(input.turnStartVisibleIndices, target);

  return {
    startVisibleIndex,
    endVisibleIndex: lastVisibleIndex,
    itemCount: visibleCount - startVisibleIndex,
    canPrepend: startVisibleIndex > 0,
  };
}

export function prependWindowStart(
  window: TranscriptWindow,
  turnStartVisibleIndices: readonly number[],
  batchSize?: number,
): number | null {
  if (window.startVisibleIndex <= 0) return null;
  const target = window.startVisibleIndex - batchOf(batchSize);
  const nextStart = snapToTurnStart(turnStartVisibleIndices, target);
  return nextStart < window.startVisibleIndex ? nextStart : null;
}

export function revealWindowStart(
  window: TranscriptWindow,
  turnStartVisibleIndices: readonly number[],
  visibleIndex: number,
): number | null {
  if (visibleIndex < 0 || visibleIndex >= window.startVisibleIndex) return null;
  const nextStart = snapToTurnStart(turnStartVisibleIndices, visibleIndex);
  return nextStart < window.startVisibleIndex ? nextStart : null;
}

export function decidePrepend(
  window: TranscriptWindow,
  distanceFromTopPx: number,
  triggerPx: number = TRANSCRIPT_WINDOW_PREPEND_TRIGGER_PX,
): boolean {
  if (!window.canPrepend) return false;
  return distanceFromTopPx <= triggerPx;
}

export function prependScrollCorrection(
  scrollHeightBefore: number,
  scrollHeightAfter: number,
): number {
  return scrollHeightAfter - scrollHeightBefore;
}
