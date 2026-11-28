export type MainViewSelectionStep = "next" | "previous";

export function stepMainViewSelection(
  ids: readonly string[],
  currentId: string | null,
  step: MainViewSelectionStep,
): string | null {
  if (ids.length === 0) return null;
  const index = currentId === null ? -1 : ids.indexOf(currentId);
  if (index === -1) return step === "next" ? ids[0] : ids[ids.length - 1];
  const delta = step === "next" ? 1 : -1;
  return ids[Math.min(ids.length - 1, Math.max(0, index + delta))];
}

export type MainViewSelection =
  | { action: "keep"; id: string }
  | { action: "select"; id: string }
  | { action: "clear" };

export function reconcileMainViewSelection(
  ids: readonly string[],
  currentId: string | null,
  previousIds: readonly string[] = [],
): MainViewSelection {
  if (ids.length === 0) return { action: "clear" };
  if (currentId !== null && ids.includes(currentId)) return { action: "keep", id: currentId };
  const previousIndex = currentId === null ? -1 : previousIds.indexOf(currentId);
  const index = previousIndex === -1 ? 0 : Math.min(previousIndex, ids.length - 1);
  return { action: "select", id: ids[index] };
}
