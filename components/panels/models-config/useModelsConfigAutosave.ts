import { useEffect } from "react";
import {
  saveModelsConfig,
  selectModelsConfigDirty,
  selectModelsConfigProblem,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";

const AUTOSAVE_DELAY_MS = 800;

export function useModelsConfigAutosave(): void {
  const { view } = useModelsConfigPanel();

  useEffect(() => {
    const blocked =
      view.saving ||
      view.saveError !== null ||
      view.oauthInProgress ||
      view.rawEdit !== null ||
      view.providerRawEdit !== null ||
      selectModelsConfigProblem(view) !== null ||
      !selectModelsConfigDirty(view);
    if (blocked) return;
    const timer = setTimeout(() => {
      void saveModelsConfig();
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [view]);
}
