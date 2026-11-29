import type { ExperimentalConfig } from "./config-types";
import { MAIN_VIEW_KINDS, type MainViewKind } from "./mainView";

export function hiddenMainViewKinds(
  experimental: ExperimentalConfig | null | undefined,
): MainViewKind[] {
  const hidden: MainViewKind[] = [];
  if (experimental?.open_management === false) hidden.push("openManagement");
  if (experimental?.mcp_services === false) hidden.push("mcp");
  return hidden;
}

export function visibleMainViewKinds(hidden: readonly MainViewKind[]): MainViewKind[] {
  if (hidden.length === 0) return [...MAIN_VIEW_KINDS];
  const hiddenSet = new Set(hidden);
  return MAIN_VIEW_KINDS.filter((kind) => !hiddenSet.has(kind));
}
