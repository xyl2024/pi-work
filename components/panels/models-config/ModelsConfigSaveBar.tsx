"use client";

import { useI18n } from "@/hooks/useI18n";
import {
  focusModelsConfigProblem,
  saveModelsConfig,
  selectModelsConfigProblem,
  selectModelsConfigSaveBarPhase,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import { modelsConfigProblemText } from "@/lib/client/models-config-problem-text";
import styles from "./models-config.module.css";

export function ModelsConfigSaveBar() {
  const { t } = useI18n();
  const { view } = useModelsConfigPanel();
  const phase = selectModelsConfigSaveBarPhase(view);
  if (phase !== "saving" && phase !== "failed" && phase !== "blocked") return null;

  const problem = selectModelsConfigProblem(view);
  const problemProvider = problem?.location.providerName ?? null;
  const problemText = modelsConfigProblemText(
    problem,
    t,
    problemProvider === null ? undefined : view.providerNames[problemProvider] ?? problemProvider,
  );

  return (
    <div className={styles.saveBar}>
      <span
        className={styles.saveBarStatus}
        data-tone={phase === "failed" || phase === "blocked" ? "error" : undefined}
        role={phase === "failed" || phase === "blocked" ? "alert" : "status"}
      >
        {phase === "failed" ? view.saveError
          : phase === "blocked" && problem && problemText ? (
            <button type="button" className={styles.saveBarProblem} onClick={() => focusModelsConfigProblem(problem)}>
              {problemText}
            </button>
          )
          : t("Saving...")}
      </span>
      {phase === "failed" && (
        <button type="button" className={styles.button} onClick={() => { void saveModelsConfig(); }}>
          {t("Retry")}
        </button>
      )}
    </div>
  );
}
