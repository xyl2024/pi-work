"use client";

import { useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { ListSkeleton } from "@/components/settings/models-config/ListSkeleton";
import { useModelsApi } from "@/components/settings/models-config/use-catalog-entries";
import { convertModelsConfigProvider, modelsConfigPanel } from "@/lib/client/models-config-panel";
import styles from "./models-config.module.css";

export function ModelsConfigConvertPage({ providerId }: { providerId: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const { data, loading } = useModelsApi({
    providerId,
    messages: { loadFailureKey: "Failed to load model catalog" },
  });
  const catalogProvider = data.catalog.providers.find((provider) => provider.id === providerId);
  const models = catalogProvider?.models ?? [];
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const checkedIds = selected ?? new Set(models.map((model) => model.id));
  const allChecked = models.length > 0 && checkedIds.size === models.length;
  const partiallyChecked = checkedIds.size > 0 && !allChecked;

  const toggle = (id: string) => {
    const next = new Set(checkedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const toggleAll = () => {
    setSelected(allChecked ? new Set() : new Set(models.map((model) => model.id)));
  };

  const convert = async () => {
    setSubmitting(true);
    const result = await convertModelsConfigProvider(providerId, [...checkedIds]);
    setSubmitting(false);
    if (result.ok) {
      toast.show({ kind: "success", message: t("Converted to {name}. API key copied.", { name: result.name }) });
    } else {
      toast.show({ kind: "error", message: result.error });
    }
  };

  return (
    <div className={styles.authPage}>
      <div className={styles.authSection}>
        <div className={styles.toolbar}>
          <h3 className={styles.title}>{t("Convert to custom models")}</h3>
          <div className={styles.modelActions}>
            {models.length > 0 && (
              <button
                type="button"
                className={`${styles.button} ${styles.primary}`}
                onClick={() => {
                  void convert();
                }}
                disabled={submitting || checkedIds.size === 0}
              >
                {submitting ? t("Converting...") : t("Convert {n} models", { n: checkedIds.size })}
              </button>
            )}
          </div>
        </div>
        {loading ? (
          <ListSkeleton rows={4} label={t("Loading models...")} />
        ) : models.length === 0 ? (
          <p className={styles.muted}>{t("No available models")}</p>
        ) : (
          <div className={styles.convertList} role="group" aria-label={t("Convert to custom models")}>
            <label className={`${styles.convertRow} ${styles.convertAll}`}>
              <input
                type="checkbox"
                checked={allChecked}
                ref={(node) => {
                  if (node) node.indeterminate = partiallyChecked;
                }}
                onChange={toggleAll}
              />
              <span className={styles.convertName}>{t("Select all")}</span>
            </label>
            {models.map((model) => (
              <label key={model.id} className={styles.convertRow}>
                <input type="checkbox" checked={checkedIds.has(model.id)} onChange={() => toggle(model.id)} />
                <span className={styles.convertName}>{model.name}</span>
                <span className={styles.convertId}>{model.id}</span>
              </label>
            ))}
          </div>
        )}
        <button type="button" className={styles.button} onClick={() => modelsConfigPanel.back()}>
          {t("Back")}
        </button>
      </div>
    </div>
  );
}
