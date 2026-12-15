"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ListSkeleton } from "@/components/settings/models-config/ListSkeleton";
import { discoverCandidates, type DiscoveredModel } from "@/lib/shared/models-discover";
import { discoverModels } from "@/lib/client/models-config-io";
import {
  applyModelsConfigDiscoveredModels,
  modelsConfigPanel,
  useModelsConfigPanel,
} from "@/lib/client/models-config-panel";
import styles from "./models-config.module.css";

type DiscoverPhase =
  { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; models: DiscoveredModel[] };

export function ModelsConfigDiscoverPage({ providerName }: { providerName: string }) {
  const { t } = useI18n();
  const { view } = useModelsConfigPanel();
  const provider = view.config.providers?.[providerName];
  const api = provider?.api ?? "";
  const baseUrl = provider?.baseUrl ?? "";
  const apiKey = provider?.apiKey ?? "";
  const configuredModels = useMemo(() => provider?.models ?? [], [provider?.models]);
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<DiscoverPhase>({ phase: "loading" });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const lockedId = view.defaultModel?.provider === providerName ? view.defaultModel.modelId : null;
  const isLocked = (id: string) => lockedId === id;
  const isChecked = (id: string) => isLocked(id) || selected.has(id);

  useEffect(() => {
    let active = true;
    setPhase({ phase: "loading" });
    void discoverModels({ api, baseUrl, apiKey }).then((result) => {
      if (!active) return;
      if (!result.ok) {
        setPhase({ phase: "error", message: result.error });
        return;
      }
      setPhase({ phase: "ready", models: result.models });
      setSelected(new Set(configuredModels.map((model) => model.id)));
    });
    return () => {
      active = false;
    };
  }, [attempt, api, baseUrl, apiKey, configuredModels]);

  const candidates = useMemo(
    () => (phase.phase === "ready" ? discoverCandidates(configuredModels, phase.models) : []),
    [configuredModels, phase],
  );
  const needle = query.trim().toLowerCase();
  const visible = candidates.filter(
    (candidate) => !needle || `${candidate.name} ${candidate.id}`.toLowerCase().includes(needle),
  );
  const checkedCount = candidates.filter((candidate) => isChecked(candidate.id)).length;
  const toggle = (id: string) => {
    if (isLocked(id)) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const apply = useCallback(() => {
    if (phase.phase !== "ready") return;
    applyModelsConfigDiscoveredModels(providerName, phase.models, [...selected]);
  }, [phase, providerName, selected]);

  return (
    <div className={styles.authPage} data-discover-phase={phase.phase}>
      <div className={styles.authSection}>
        <div className={styles.toolbar}>
          <h3 className={styles.title}>{t("Available models")}</h3>
          <div className={styles.modelActions}>
            {candidates.length > 0 && (
              <input
                type="search"
                name="discover-model-filter"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("Search models...")}
                aria-label={t("Search models...")}
                className={styles.search}
              />
            )}
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={apply}
              disabled={phase.phase !== "ready" || checkedCount === 0}
            >
              {t("Use {n} models", { n: checkedCount })}
            </button>
          </div>
        </div>
        {phase.phase === "loading" ? (
          <ListSkeleton rows={4} label={t("Fetching models...")} />
        ) : phase.phase === "error" ? (
          <div className={styles.discoverError} role="alert">
            <span className={styles.muted}>{phase.message}</span>
            <button type="button" className={styles.button} onClick={() => setAttempt(attempt + 1)}>
              {t("Retry")}
            </button>
          </div>
        ) : visible.length === 0 ? (
          <p className={styles.muted}>{t(candidates.length === 0 ? "No available models" : "No matching models")}</p>
        ) : (
          <div className={styles.convertList} role="group" aria-label={t("Available models")}>
            {visible.map((candidate) => (
              <label
                key={candidate.id}
                className={styles.convertRow}
                data-model-id={candidate.id}
                data-configured={candidate.configured ? "true" : undefined}
                data-local={candidate.local ? "true" : undefined}
                data-locked={isLocked(candidate.id) ? "true" : undefined}
              >
                <input
                  type="checkbox"
                  checked={isChecked(candidate.id)}
                  disabled={isLocked(candidate.id)}
                  onChange={() => toggle(candidate.id)}
                />
                <span className={styles.convertName}>{candidate.name}</span>
                <span className={styles.convertId}>{candidate.id}</span>
                {candidate.local && <span className={styles.convertLocal}>{t("From local config")}</span>}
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
