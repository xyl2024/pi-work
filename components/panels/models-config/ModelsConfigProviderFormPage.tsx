"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ProviderFields } from "@/components/settings/models-config/ProviderFields";
import { AdvancedSettings } from "@/components/settings/models-config/AdvancedSettings";
import { FormRawSection } from "@/components/panels/models-config/FormTail";
import {
  applyModelsConfigProviderRawEdit,
  beginModelsConfigProviderRawEdit,
  cancelModelsConfigProviderRawEdit,
  openModelsConfigDiscover,
  renameModelsConfigProvider,
  selectModelsConfigProblem,
  updateModelsConfigProvider,
  updateModelsConfigProviderRawEdit,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import { modelsConfigProblemText } from "@/lib/client/models-config-problem-text";
import { modelsConfigProblem } from "@/lib/shared/models-config-draft";
import { DISCOVER_PREFLIGHT_TEXT, discoverPreflight } from "@/lib/shared/models-discover";
import type { ProviderEntry } from "@/lib/shared/models-config";
import styles from "./models-config.module.css";

type ProviderAdvancedField = "headers" | "compat" | "modelOverrides";

export function ModelsConfigProviderFormPage({ name }: { name: string }) {
  const { t } = useI18n();
  const { view: state } = useModelsConfigPanel();
  const { config, providerNames } = state;
  const provider = config.providers?.[name];
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const endpointKey = `${provider?.api ?? ""}\n${provider?.baseUrl ?? ""}\n${provider?.apiKey ?? ""}`;

  useEffect(() => {
    setDiscoverError(null);
  }, [endpointKey]);

  if (!provider) return null;

  const providerRawEdit = state.providerRawEdit?.providerName === name ? state.providerRawEdit : null;
  const summaryJson = JSON.stringify(provider, null, 2);
  const problem = selectModelsConfigProblem(state);
  const displayName = providerNames[name] ?? name;
  const nameError =
    problem && problem.location.providerName === name
      ? (modelsConfigProblemText(problem, t, displayName) ?? undefined)
      : undefined;
  const rawError = providerRawEdit
    ? modelsConfigProblemText(modelsConfigProblem(providerRawEdit.text, name), t, displayName)
    : null;

  const setAdvanced = (field: ProviderAdvancedField) => (next: Record<string, unknown> | undefined) => {
    updateModelsConfigProvider(name, { ...provider, [field]: next } as ProviderEntry);
  };

  const fetchAvailableModels = () => {
    const preflight = discoverPreflight({
      api: provider.api,
      baseUrl: provider.baseUrl,
      apiKey: provider.apiKey,
    });
    if (!preflight.ok) {
      setDiscoverError(t(DISCOVER_PREFLIGHT_TEXT[preflight.issue], preflight.params));
      return;
    }
    openModelsConfigDiscover(name);
  };

  return (
    <div className={styles.formPage}>
      <section className={styles.formSection}>
        <ProviderFields
          name={providerNames[name] ?? name}
          provider={provider}
          onChange={(next) => updateModelsConfigProvider(name, next)}
          onRename={(nextName) => renameModelsConfigProvider(name, nextName)}
          nameError={nameError}
        />
        <div className={styles.discoverError}>
          <button type="button" className={styles.button} onClick={fetchAvailableModels}>
            {t("Fetch available models")}
          </button>
          {discoverError && (
            <span role="alert" className={styles.formError}>
              {discoverError}
            </span>
          )}
        </div>
      </section>

      <details className={styles.formSection} open>
        <summary className={styles.formSectionHeader}>{t("Advanced")}</summary>
        <div className={styles.formSectionBody}>
          <AdvancedSettings
            title={t("Provider settings")}
            groups={[
              {
                key: "headers",
                label: t("Headers"),
                value: provider.headers as Record<string, unknown> | undefined,
                onChange: setAdvanced("headers"),
              },
              {
                key: "compat",
                label: "compat",
                value: provider.compat as Record<string, unknown> | undefined,
                onChange: setAdvanced("compat"),
              },
              {
                key: "modelOverrides",
                label: "modelOverrides",
                value: provider.modelOverrides as Record<string, unknown> | undefined,
                onChange: setAdvanced("modelOverrides"),
              },
            ]}
          />
        </div>
      </details>

      <FormRawSection
        summaryJson={summaryJson}
        editing={providerRawEdit !== null}
        draft={providerRawEdit?.text ?? ""}
        error={rawError}
        onEnterEdit={() => beginModelsConfigProviderRawEdit(name, summaryJson)}
        onDraftChange={updateModelsConfigProviderRawEdit}
        onCancel={cancelModelsConfigProviderRawEdit}
        onApply={applyModelsConfigProviderRawEdit}
      />
    </div>
  );
}
