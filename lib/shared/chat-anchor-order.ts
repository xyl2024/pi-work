import type { ChatTimelineDivider } from "./chat-timeline";
import type { ModelRetry } from "./model-retry";
import type { ChangeMarker, CompactionPoint, SystemPromptChange } from "./types";

export const DIVIDER_ORDER: Record<ChatTimelineDivider["kind"], number> = {
  compaction: 0,
  change: 1,
  system_prompt: 2,
  model_retry: 3,
};

export type AnchorAvailability = {
  structural?: (anchorIndex: number) => boolean;
  system_prompt?: (anchorIndex: number) => boolean;
  live_batch?: (anchorIndex: number) => boolean;
  retry?: (anchorIndex: number) => boolean;
};

export type AnchorItemKind = "structural" | "system_prompt" | "live_batch" | "retry" | "message";

export interface AnchorPlanItem {
  kind: AnchorItemKind;
  anchorIndex: number;
}

export interface AnchorRangeInput {
  windowStartVisibleIndex: number;
  anchors: readonly number[];
  includeMessage?: boolean;
  availability?: AnchorAvailability;
}

export interface AnchorRangePlan {
  windowStartVisibleIndex: number;
  items: AnchorPlanItem[];
  includedAnchors: number[];
  excludedAnchors: number[];
}

export const ANCHOR_KINDS: readonly Exclude<AnchorItemKind, "message">[] = [
  "structural",
  "live_batch",
  "system_prompt",
  "retry",
];

function plannedKinds(availability: AnchorAvailability): Exclude<AnchorItemKind, "message">[] {
  return ANCHOR_KINDS.filter((kind) => availability[kind]);
}

export function planAnchorRange(input: AnchorRangeInput): AnchorRangePlan {
  const kinds = plannedKinds(input.availability ?? {});
  const items: AnchorPlanItem[] = [];
  const includedAnchors: number[] = [];
  const excludedAnchors: number[] = [];
  for (const anchorIndex of input.anchors) {
    if (anchorIndex < input.windowStartVisibleIndex) {
      excludedAnchors.push(anchorIndex);
      continue;
    }
    includedAnchors.push(anchorIndex);
    for (const kind of kinds) {
      if (!input.availability?.[kind]?.(anchorIndex)) continue;
      items.push({ kind, anchorIndex });
    }
    if (input.includeMessage) items.push({ kind: "message", anchorIndex });
  }
  return { windowStartVisibleIndex: input.windowStartVisibleIndex, items, includedAnchors, excludedAnchors };
}

export function planTurnAnchorItems(input: AnchorRangeInput): AnchorRangePlan {
  return planAnchorRange(input);
}

export interface UserAnchorRangeInput {
  windowStartVisibleIndex: number;
  anchorIndex: number;
  availability?: AnchorAvailability;
}

export interface UserAnchorPlan {
  before: AnchorPlanItem[];
  after: AnchorPlanItem[];
}

export function planUserAnchorRange(input: UserAnchorRangeInput): UserAnchorPlan {
  const plan = planAnchorRange({
    windowStartVisibleIndex: input.windowStartVisibleIndex,
    anchors: [input.anchorIndex],
    availability: input.availability,
  });
  return {
    before: plan.items.filter((item) => item.kind === "structural"),
    after: plan.items.filter((item) => item.kind !== "structural"),
  };
}

export interface StreamingTailInput {
  tailAnchorIndex: number;
  hasLiveBatch: boolean;
  hasRetry: boolean;
}

export function planStreamingTailItems(input: StreamingTailInput): AnchorPlanItem[] {
  return planAnchorRange({
    windowStartVisibleIndex: input.tailAnchorIndex,
    anchors: [input.tailAnchorIndex],
    availability: {
      live_batch: () => input.hasLiveBatch,
      retry: () => input.hasRetry,
    },
  }).items;
}

export function planRoundAnchors(input: AnchorRangeInput): AnchorRangePlan {
  const seen = new Set<number>();
  const ordered: number[] = [];
  for (const anchorIndex of input.anchors) {
    if (seen.has(anchorIndex)) continue;
    seen.add(anchorIndex);
    ordered.push(anchorIndex);
  }
  ordered.sort((left, right) => left - right);
  return planAnchorRange({ ...input, anchors: ordered });
}

export interface FinalAnswerAnchorInput {
  anchorIndex: number;
  windowStartVisibleIndex: number;
  hasProcessItems: boolean;
  availability: AnchorAvailability;
}

export interface FinalAnswerAnchorPlan {
  anchorIndex: number;
  beforeGroup: AnchorPlanItem[];
  inGroup: AnchorPlanItem[];
}

const PROCESS_GROUP_FINAL_KINDS: ReadonlySet<AnchorItemKind> = new Set(["retry"]);
const DEFAULT_GROUP_FINAL_KINDS: ReadonlySet<AnchorItemKind> = new Set(["live_batch", "system_prompt", "retry"]);

export function planFinalAnswerAnchor(input: FinalAnswerAnchorInput): FinalAnswerAnchorPlan {
  const items = planAnchorRange({
    windowStartVisibleIndex: input.windowStartVisibleIndex,
    anchors: [input.anchorIndex],
    availability: input.availability,
  }).items;
  const grouped = input.hasProcessItems ? PROCESS_GROUP_FINAL_KINDS : DEFAULT_GROUP_FINAL_KINDS;
  return {
    anchorIndex: input.anchorIndex,
    beforeGroup: items.filter((item) => !grouped.has(item.kind)),
    inGroup: items.filter((item) => grouped.has(item.kind)),
  };
}

export function remainingAnchors(plan: AnchorRangePlan, consumedAnchors: readonly number[]): number[] {
  const consumed = new Set(consumedAnchors);
  return plan.includedAnchors.filter((anchorIndex) => !consumed.has(anchorIndex));
}

export function sortByDividerOrder(dividers: readonly ChatTimelineDivider[]): ChatTimelineDivider[] {
  return [...dividers].sort((left, right) => DIVIDER_ORDER[left.kind] - DIVIDER_ORDER[right.kind]);
}

export interface AnchorDividerBuckets {
  structural: Array<{ kind: "compaction"; point: CompactionPoint } | { kind: "change"; marker: ChangeMarker }>;
  systemPromptChanges: SystemPromptChange[];
  modelRetries: ModelRetry[];
}

export function orderAnchorDividers(dividers: readonly ChatTimelineDivider[] | undefined): AnchorDividerBuckets {
  const buckets: AnchorDividerBuckets = { structural: [], systemPromptChanges: [], modelRetries: [] };
  for (const divider of sortByDividerOrder(dividers ?? [])) {
    if (divider.kind === "system_prompt") buckets.systemPromptChanges.push(divider.change);
    else if (divider.kind === "model_retry") buckets.modelRetries.push(divider.retry);
    else buckets.structural.push(divider);
  }
  return buckets;
}
