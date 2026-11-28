"use client";

import { useI18n } from "@/hooks/useI18n";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { selectMainViewSavePhase } from "@/lib/shared/main-view-save-phase";
import {
  focusModelsConfigProblem,
  saveModelsConfig,
  selectModelsConfigProblem,
  selectModelsConfigSaveState,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import { modelsConfigProblemText } from "@/lib/client/models-config-problem-text";

export function ModelsConfigSaveBar() {
  const { t } = useI18n();
  const { view } = useModelsConfigPanel();
  const state = selectModelsConfigSaveState(view);
  const phase = selectMainViewSavePhase(state);
  if (phase !== "saving" && phase !== "failed" && phase !== "blocked") return null;

  const problem = selectModelsConfigProblem(view);
  const problemProvider = problem?.location.providerName ?? null;
  const problemText = modelsConfigProblemText(
    problem,
    t,
    problemProvider === null ? undefined : view.providerNames[problemProvider] ?? problemProvider,
  );

  return (
    <MainViewSaveBar
      state={state}
      onRetry={() => { void saveModelsConfig(); }}
      blockedMessage={problemText}
      onBlockedClick={problem === null ? undefined : () => focusModelsConfigProblem(problem)}
    />
  );
}
