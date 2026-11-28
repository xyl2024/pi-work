export type MainViewSavePhase = "hidden" | "saving" | "failed" | "blocked" | "unsaved";

export interface MainViewSaveState {
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  blocked: boolean;
}

export function selectMainViewSavePhase(state: MainViewSaveState): MainViewSavePhase {
  if (state.saving) return "saving";
  if (state.saveError) return "failed";
  if (state.blocked) return "blocked";
  if (state.dirty) return "unsaved";
  return "hidden";
}
