export type MainViewLayout = "split" | "stacked";

export type MainViewStage = "full" | "split" | "detail" | "list";

export interface MainViewStageInput {
  width: number | null;
  hasFull: boolean;
  hasDetail: boolean;
}

export const MAIN_VIEW_SPLIT_MIN_WIDTH = 720;
export const MAIN_VIEW_LIST_WIDTH = 300;

export function resolveMainViewLayout(width: number | null): MainViewLayout {
  if (width === null) return "split";
  return width >= MAIN_VIEW_SPLIT_MIN_WIDTH ? "split" : "stacked";
}

export function resolveMainViewStage({ width, hasFull, hasDetail }: MainViewStageInput): MainViewStage {
  if (hasFull) return "full";
  if (resolveMainViewLayout(width) === "split") return "split";
  return hasDetail ? "detail" : "list";
}
