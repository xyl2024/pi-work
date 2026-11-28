import type { MainViewSelectionStep } from "./main-view-selection";

export type MainViewListKeyAction =
  | { kind: "move"; step: MainViewSelectionStep }
  | { kind: "select" };

export function mainViewListKeyAction(key: string): MainViewListKeyAction | null {
  if (key === "ArrowDown") return { kind: "move", step: "next" };
  if (key === "ArrowUp") return { kind: "move", step: "previous" };
  if (key === "Enter" || key === " ") return { kind: "select" };
  return null;
}
