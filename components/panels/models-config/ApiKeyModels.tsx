"use client";

import { useI18n } from "@/hooks/useI18n";
import { ModelTable, type ModelTableItem } from "@/components/settings/models-config/ModelTable";
import { ListSkeleton } from "@/components/settings/models-config/ListSkeleton";
import { useModelsApi } from "@/components/settings/models-config/use-catalog-entries";
import { runtimeModelTableItems } from "@/lib/shared/models-config-table";
import {
  openModelsConfigConvert,
  requestModelsConfigSetDefault,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import styles from "./models-config.module.css";

export function ApiKeyModels({ providerId }: { providerId: string }) {
  const { t } = useI18n();
  const { data, loading, refreshing, refresh } = useModelsApi({
    providerId,
    messages: { refreshSuccessKey: "Models refreshed", refreshFailureKey: "Failed to refresh models" },
  });
  const { view } = useModelsConfigPanel();
  const defaultModel = view.defaultModel;
  const items = runtimeModelTableItems(data.modelList, providerId).map((entry) => {
    const item: ModelTableItem = { ...entry, provider: providerId };
    const modelId = entry.model.id;
    if (!modelId) return item;
    return {
      ...item,
      isDefault: defaultModel?.provider === providerId && defaultModel.modelId === modelId,
      onSetDefault: () => {
        void requestModelsConfigSetDefault(providerId, modelId);
      },
    };
  });
  const catalogProvider = data.catalog.providers.find((provider) => provider.id === providerId);

  return (
    <section className={styles.authSection}>
      <div className={styles.toolbar}>
        <h3 className={styles.title}>{t("Available models")}</h3>
        <div className={styles.modelActions}>
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            onClick={() => openModelsConfigConvert(providerId)}
            disabled={loading || catalogProvider === undefined || catalogProvider.models.length === 0}
          >
            {t("Convert to custom models")}
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              void refresh();
            }}
            disabled={loading || refreshing}
          >
            {refreshing ? t("Refreshing...") : t("Refresh models")}
          </button>
        </div>
      </div>
      {loading ? (
        <ListSkeleton rows={4} label={t("Loading models...")} />
      ) : items.length === 0 ? (
        <p className={styles.muted}>{t("No available models")}</p>
      ) : (
        <div className={styles.modelTable}>
          <ModelTable label={t("Available models")} items={items} modelIcons={data.modelIcons} />
        </div>
      )}
    </section>
  );
}
