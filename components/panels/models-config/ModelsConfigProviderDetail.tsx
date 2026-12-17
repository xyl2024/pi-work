"use client";

import { useState, useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ProviderGearIcon, ProviderIcon, hasProviderIcon } from "@/components/ui/ProviderIcon";
import { Tooltip } from "@/components/ui/Tooltip";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { ModelTable } from "@/components/settings/models-config/ModelTable";
import { useModelsConfigDeleteConfirm } from "./useModelsConfigDeleteConfirm";
import { ConnectionTestDialog, type ConnectionTestTarget } from "./ConnectionTestDialog";
import { modelsConfigProviderKindLabel } from "@/lib/shared/models-config-filter";
import { modelIconsFromModelsJson } from "@/lib/shared/models-config";
import {
  addModelsConfigModel,
  openModelsConfigAddProvider,
  openModelsConfigApiKey,
  openModelsConfigDiscover,
  openModelsConfigModel,
  openModelsConfigOAuth,
  openModelsConfigProviderForm,
  requestModelsConfigModelDelete,
  requestModelsConfigProviderDelete,
  requestModelsConfigSetDefault,
  selectModelsConfigChangedProviderNames,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import styles from "./models-config.module.css";

export function ModelsConfigProviderDetail({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const { view: state } = useModelsConfigPanel();
  const confirmDelete = useModelsConfigDeleteConfirm();
  const [testTarget, setTestTarget] = useState<ConnectionTestTarget | null>(null);
  const { config, providerNames, selected, oauthProviders, apiKeyProviders } = state;
  const [search, setSearch] = useState({ key: "", query: "" });
  const modelIcons = useMemo(() => modelIconsFromModelsJson(config), [config]);

  const selectedProvider = selected?.name ?? null;
  const kind = selected?.kind ?? "custom";
  const provider = kind === "custom" && selectedProvider !== null ? config.providers?.[selectedProvider] : undefined;
  const oauthProvider =
    kind === "subscription" ? oauthProviders.find((item) => item.id === selectedProvider) : undefined;
  const apiKeyProvider = kind === "apiKey" ? apiKeyProviders.find((item) => item.id === selectedProvider) : undefined;

  const known =
    selectedProvider !== null &&
    (kind === "custom"
      ? provider !== undefined
      : kind === "subscription"
        ? oauthProvider !== undefined
        : apiKeyProvider !== undefined);

  if (!known || selectedProvider === null) {
    const hasProviders =
      Object.keys(config.providers ?? {}).length > 0 ||
      oauthProviders.some((item) => item.loggedIn) ||
      apiKeyProviders.some((item) => item.configured);
    return (
      <div className={`${styles.empty} ${styles.welcome}`}>
        <span className={styles.providerIcon} aria-hidden="true">
          <ProviderGearIcon size={24} />
        </span>
        <span>{t(hasProviders ? "Select a provider" : "Connect your first provider")}</span>
        <button type="button" className={`${styles.button} ${styles.primary}`} onClick={openModelsConfigAddProvider}>
          + {t("Add provider")}
        </button>
      </div>
    );
  }

  const models = provider?.models ?? [];
  const searchKey = `${kind}:${selectedProvider}`;
  const query = search.key === searchKey ? search.query : "";
  const needle = query.trim().toLowerCase();
  const visible = models
    .map((model, index) => ({ model, index }))
    .filter(({ model }) => !needle || `${model.name ?? ""} ${model.id}`.toLowerCase().includes(needle));
  const connected =
    kind === "subscription" ? oauthProvider!.loggedIn : kind === "apiKey" ? apiKeyProvider!.configured : null;
  const title =
    providerNames[selectedProvider] ??
    (kind === "subscription"
      ? oauthProvider!.name
      : kind === "apiKey"
        ? apiKeyProvider!.displayName
        : selectedProvider);
  const iconId = provider?.icon ?? selectedProvider;
  const modelCount = kind === "custom" ? models.length : kind === "apiKey" ? apiKeyProvider!.modelCount : null;
  const openAuth = () => {
    if (kind === "subscription") openModelsConfigOAuth(selectedProvider);
    if (kind === "apiKey") openModelsConfigApiKey(selectedProvider);
  };
  const changed = kind === "custom" && selectModelsConfigChangedProviderNames(state).includes(selectedProvider);

  return (
    <div className={styles.detail}>
      <MainViewDetailHeader
        title={title}
        onBack={onBack ?? null}
        icon={
          <span className={styles.providerIcon} aria-hidden="true">
            {hasProviderIcon(iconId) ? <ProviderIcon id={iconId} size={18} /> : <ProviderGearIcon size={18} />}
          </span>
        }
        badge={
          <>
            <span className={styles.sourceBadge}>{t(modelsConfigProviderKindLabel(kind))}</span>
            {connected !== null && (
              <button
                type="button"
                className={styles.statusButton}
                data-connected={connected ? "true" : undefined}
                onClick={openAuth}
              >
                <span className={styles.statusDot} aria-hidden="true" />
                {t(connected ? "Connected" : "Not connected")}
              </button>
            )}
            {changed && <MainViewDot tone="unsaved" label={t("Unsaved changes")} />}
          </>
        }
        actions={
          kind === "custom" ? (
            <>
              <button
                type="button"
                className={styles.button}
                onClick={() => openModelsConfigProviderForm(selectedProvider)}
              >
                {t("Settings")}
              </button>
              <Tooltip content={t("Delete provider")}>
                <button
                  type="button"
                  className={styles.dangerIconButton}
                  aria-label={t("Delete provider")}
                  onClick={() => {
                    void confirmDelete(() => requestModelsConfigProviderDelete(selectedProvider));
                  }}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 6h18" />
                    <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                    <path d="M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" />
                  </svg>
                </button>
              </Tooltip>
            </>
          ) : null
        }
        meta={modelCount !== null ? t("{n} models", { n: modelCount }) : null}
      />
      {kind === "custom" && (
        <div className={styles.detailBody}>
          <div className={styles.toolbar}>
            <h3 className={styles.title}>{t("Models")}</h3>
            <div className={styles.modelActions}>
              {models.length > 0 && (
                <input
                  type="search"
                  name="provider-model-filter"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  value={query}
                  onChange={(event) => setSearch({ key: searchKey, query: event.target.value })}
                  placeholder={t("Search models...")}
                  aria-label={t("Search models...")}
                  className={styles.search}
                />
              )}
              <button
                type="button"
                className={styles.button}
                onClick={() => openModelsConfigDiscover(selectedProvider)}
              >
                {t("Fetch available models")}
              </button>
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                onClick={() => addModelsConfigModel(selectedProvider)}
              >
                + {t("Add model")}
              </button>
            </div>
          </div>
          {visible.length === 0 ? (
            <div className={styles.empty}>
              <span>{t(models.length === 0 ? "No models" : "No matching models")}</span>
              <button
                type="button"
                className={styles.button}
                onClick={() =>
                  models.length === 0
                    ? addModelsConfigModel(selectedProvider)
                    : setSearch({ key: searchKey, query: "" })
                }
              >
                {t(models.length === 0 ? "Add model" : "Clear search")}
              </button>
            </div>
          ) : (
            <div className={styles.modelTable}>
              <ModelTable
                label={t("Models")}
                modelIcons={modelIcons}
                items={visible.map(({ model, index }) => ({
                  key: `${selectedProvider}:${index}:${model.id}`,
                  provider: selectedProvider,
                  model,
                  onEdit: () => openModelsConfigModel(selectedProvider, index),
                  isDefault:
                    state.defaultModel?.provider === selectedProvider && state.defaultModel.modelId === model.id,
                  onSetDefault: model.id
                    ? () => {
                        void requestModelsConfigSetDefault(selectedProvider, model.id!);
                      }
                    : undefined,
                  onTest: model.id
                    ? () =>
                        setTestTarget({
                          provider: selectedProvider,
                          displayName: title,
                          modelIds: [model.id],
                        })
                    : undefined,
                  onRemove: () => {
                    void confirmDelete(() => requestModelsConfigModelDelete(selectedProvider, index));
                  },
                }))}
              />
            </div>
          )}
        </div>
      )}
      {testTarget && <ConnectionTestDialog target={testTarget} onClose={() => setTestTarget(null)} />}
    </div>
  );
}
