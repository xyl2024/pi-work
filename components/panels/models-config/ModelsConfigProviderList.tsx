"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ProviderGearIcon, ProviderIcon, hasProviderIcon } from "@/components/ui/ProviderIcon";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList, type MainViewListGroup } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import {
  modelsConfigPanel,
  openModelsConfigAddProvider,
  openModelsConfigCatalog,
  selectModelsConfigChangedProviderNames,
  selectModelsConfigProvider,
  setModelsConfigProviderFilter,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import {
  filterModelsConfigProviderSections,
  modelsConfigProviderSections,
  type ModelsConfigProviderRow,
} from "@/lib/shared/models-config-filter";
import styles from "./models-config.module.css";

const MATCH_PREVIEW_LIMIT = 2;

function selectedRowId(row: ModelsConfigProviderRow): string {
  return row.key;
}

function matchedLabel(row: ModelsConfigProviderRow): string | null {
  if (row.matchedModels.length === 0) return null;
  const shown = row.matchedModels.slice(0, MATCH_PREVIEW_LIMIT).join(", ");
  const rest = row.matchedModels.length - MATCH_PREVIEW_LIMIT;
  return rest > 0 ? `${shown} +${rest}` : shown;
}

export function ModelsConfigProviderList() {
  const { t } = useI18n();
  const { view } = useModelsConfigPanel();
  const {
    config,
    oauthProviders,
    apiKeyProviders,
    providerFilter,
    selected,
    providerNames,
    loaded,
    loadError,
  } = view;
  const changedProviders = selectModelsConfigChangedProviderNames(view);
  const sections = useMemo(
    () =>
      modelsConfigProviderSections({
        oauthProviders,
        apiKeyProviders,
        providers: config.providers ?? {},
        providerNames,
        changedProviders,
      }),
    [oauthProviders, apiKeyProviders, config.providers, providerNames, changedProviders],
  );
  const visible = useMemo(
    () => filterModelsConfigProviderSections(sections, providerFilter),
    [sections, providerFilter],
  );
  const total = useMemo(
    () => sections.reduce((count, section) => count + section.rows.length, 0),
    [sections],
  );
  const visibleCount = useMemo(
    () => visible.reduce((count, section) => count + section.rows.length, 0),
    [visible],
  );

  const rowsById = useMemo(() => {
    const map = new Map<string, ModelsConfigProviderRow>();
    for (const section of visible) {
      for (const row of section.rows) map.set(selectedRowId(row), row);
    }
    return map;
  }, [visible]);

  const openRow = (id: string) => {
    const row = rowsById.get(id);
    if (row === undefined) return;
    selectModelsConfigProvider(row.id, row.kind);
  };

  const groups: MainViewListGroup[] = visible.map((section) => ({
    key: section.kind,
    title: t(section.titleKey),
    count: section.rows.length,
    ids: section.rows.map(selectedRowId),
    rows: section.rows.map((row) => {
      const iconId = row.kind === "custom" ? config.providers?.[row.id]?.icon ?? row.id : row.id;
      const preview = matchedLabel(row);
      const meta = row.kind === "subscription" ? null : t("{n} models", { n: row.modelCount });
      const description = [meta, preview].filter((part) => part !== null).join(" · ");
      return (
        <MainViewListRow
          key={row.key}
          id={selectedRowId(row)}
          name={row.name}
          leading={
            <span className={styles.providerIcon} aria-hidden="true">
              {iconId && hasProviderIcon(iconId) ? <ProviderIcon id={iconId} size={18} /> : <ProviderGearIcon size={18} />}
            </span>
          }
          nameSuffix={
            row.changed ? (
              <span
                className={styles.unsavedDot}
                role="img"
                aria-label={t("Unsaved changes")}
                title={t("Unsaved changes")}
              />
            ) : null
          }
          description={description === "" ? null : description}
        />
      );
    }),
  }));

  return (
    <div className={styles.navigation}>
      <MainViewHeader
        title={t("Providers")}
        count={t("{n} providers", { n: total })}
        actions={
          <button type="button" className={styles.button} onClick={openModelsConfigCatalog}>
            {t("Model catalog")}
          </button>
        }
        onNew={openModelsConfigAddProvider}
        newLabel={t("Add provider")}
        search={{
          value: providerFilter,
          onChange: setModelsConfigProviderFilter,
          placeholder: t("Search providers and models..."),
        }}
      />
      <MainViewList
        groups={groups}
        selectedId={selected === null ? null : `${selected.kind}:${selected.name}`}
        onSelect={openRow}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: total,
          visibleCount,
          query: providerFilter,
        }}
        onRetry={() => modelsConfigPanel.reload()}
        onClearSearch={() => setModelsConfigProviderFilter("")}
        ariaLabel={t("Providers")}
        empty={
          <div className={styles.listEmpty}>
            <span>{t("No providers configured")}</span>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={openModelsConfigAddProvider}
            >
              {t("Add provider")}
            </button>
          </div>
        }
      />
    </div>
  );
}
