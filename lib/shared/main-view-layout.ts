export type MainViewLayout = "split" | "stacked";

export const MAIN_VIEW_SPLIT_MIN_WIDTH = 720;
export const MAIN_VIEW_LIST_WIDTH = 300;

export function resolveMainViewLayout(width: number | null): MainViewLayout {
  if (width === null) return "split";
  return width >= MAIN_VIEW_SPLIT_MIN_WIDTH ? "split" : "stacked";
}
