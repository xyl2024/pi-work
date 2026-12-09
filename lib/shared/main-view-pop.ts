export type MainViewPopStep = "exit-full" | "clear-detail" | "exit-view";

export interface MainViewPopState {
  hasFull: boolean;
  hasDetail: boolean;
}

export function resolveMainViewPop({ hasFull, hasDetail }: MainViewPopState): MainViewPopStep {
  if (hasFull) return "exit-full";
  if (hasDetail) return "clear-detail";
  return "exit-view";
}
