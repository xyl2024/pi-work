import type { ChatTimelineDivider } from "./chat-timeline";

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

export function sortedUniqueAnchors(anchors: readonly number[]): number[] {
  return [...new Set(anchors)].sort((left, right) => left - right);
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

export interface UserAnchorRangeInput {
  windowStartVisibleIndex: number;
  anchorIndex: number;
  availability?: AnchorAvailability;
}

export interface UserAnchorPlan {
  before: AnchorPlanItem[];
  after: AnchorPlanItem[];
}

const USER_ANCHOR_BEFORE_KINDS: ReadonlySet<AnchorItemKind> = new Set<AnchorItemKind>(["structural", "retry"]);

export function planUserAnchorRange(input: UserAnchorRangeInput): UserAnchorPlan {
  const plan = planAnchorRange({
    windowStartVisibleIndex: input.windowStartVisibleIndex,
    anchors: [input.anchorIndex],
    availability: input.availability,
  });
  return {
    before: plan.items.filter((item) => USER_ANCHOR_BEFORE_KINDS.has(item.kind)),
    after: plan.items.filter((item) => !USER_ANCHOR_BEFORE_KINDS.has(item.kind)),
  };
}

export function planRoundAnchors(input: AnchorRangeInput): AnchorRangePlan {
  return planAnchorRange({ ...input, anchors: sortedUniqueAnchors(input.anchors) });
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
