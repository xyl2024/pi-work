export type MainViewListPhase = "loading" | "error" | "empty" | "no-match" | "ready";

export interface MainViewListStateInput {
  loaded: boolean;
  error: string | null;
  totalCount: number;
  visibleCount: number;
  query: string;
}

export function selectMainViewListPhase(input: MainViewListStateInput): MainViewListPhase {
  if (!input.loaded) return "loading";
  if (input.error) return "error";
  if (input.totalCount === 0) return input.query.trim() === "" ? "empty" : "no-match";
  if (input.visibleCount === 0) return "no-match";
  return "ready";
}

export function mainViewListSettled(loaded: boolean, error: string | null): boolean {
  return loaded || error !== null;
}

export function mainViewListRowIds(
  groups: readonly { ids: readonly string[] }[],
  flatIds: readonly string[],
): string[] {
  if (groups.length === 0) return [...flatIds];
  return groups.flatMap((group) => [...group.ids]);
}
