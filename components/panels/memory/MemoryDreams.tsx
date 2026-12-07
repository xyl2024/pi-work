"use client";

import { useEffect } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useSettings } from "@/hooks/settingsStore";
import { PrimaryButton } from "@/components/settings/controls";
import {
  loadMemoryDreams,
  retryMemoryDreams,
  startMemoryDream,
  toggleMemoryDreamRun,
  useMemoryPanel,
} from "@/lib/client/memory-panel";
import { relativeTime } from "@/lib/shared/relativeTime";
import { MEMORY_DREAM_ACTION_LABEL, type MemoryDreamRun } from "@/lib/shared/memory-dream";
import styles from "./memory.module.css";

function useDreamStatusLabel(): (run: MemoryDreamRun) => string {
  const { t } = useI18n();
  return (run) => {
    if (run.status === "running") return t("Running");
    if (run.status === "success") return t("Done");
    if (run.status === "unfinished") return t("Unfinished");
    return t("Failed");
  };
}

function dreamStatusColor(status: MemoryDreamRun["status"]): string {
  if (status === "success") return "var(--success)";
  if (status === "running") return "var(--info)";
  if (status === "unfinished") return "var(--warning)";
  return "var(--error)";
}

export function MemoryDreams() {
  const { t } = useI18n();
  const { view } = useMemoryPanel();
  const settings = useSettings();
  const dreamingOff = settings?.memory.rhythm === "off";
  const statusLabel = useDreamStatusLabel();
  const dreams = view.dreams;
  const running = dreams?.running ?? null;
  const last = dreams?.last ?? null;
  const next = dreams?.next ?? null;
  const runs = dreams?.runs ?? [];

  useEffect(() => {
    if (view.dreamsError === null) loadMemoryDreams();
  }, [view.loaded, dreams, view.dreamsLoading, view.dreamsError]);

  return (
    <section className={styles.dreams}>
      <div className={styles.dreamsHead}>
        <span className={styles.dreamsTitle}>{t("Dreaming")}</span>
        <span className={styles.dreamsMeta}>
          {last === null
            ? t("Never dreamed yet")
            : t("Last {when} · {status}", {
                when: relativeTime(last.endedAt, t("never")),
                status: statusLabel(last),
              })}
        </span>
        <span className={styles.dreamsMeta}>
          {next === null
            ? t("Next: not scheduled")
            : t("Next: {when}", { when: new Date(next).toLocaleString() })}
        </span>
        {!dreamingOff && (
          <PrimaryButton
            onClick={() => void startMemoryDream()}
            disabled={running !== null || view.startingDream}
          >
            {running === null ? t("Dream now") : t("Dreaming…")}
          </PrimaryButton>
        )}
      </div>

      {running === null && last?.status === "success" && (
        <div className={styles.dreamsNote}>{t("Notes take effect in the next session.")}</div>
      )}
      {view.dreamsError !== null && (
        <div className={styles.dreamsError}>
          {t("Dreaming history is unavailable: {reason}", { reason: view.dreamsError })}
          <button type="button" className={styles.dreamsRetry} onClick={retryMemoryDreams}>
            {t("Retry")}
          </button>
        </div>
      )}

      {runs.length > 0 && (
        <div className={styles.dreamsRuns}>
          {runs.map((run) => {
            const open = view.openDreamRunId === run.id;
            const record = open ? view.dreamRecord?.record ?? null : null;
            return (
              <div key={run.id} className={styles.dreamRun}>
                <button
                  type="button"
                  className={styles.dreamRunRow}
                  onClick={() => toggleMemoryDreamRun(run.id)}
                  aria-expanded={open}
                >
                  <span style={{ color: dreamStatusColor(run.status) }}>●</span>
                  <span className={styles.dreamRunTime}>
                    {relativeTime(run.endedAt ?? run.startedAt, t("never"))}
                  </span>
                  <span className={styles.dreamRunStatus}>
                    {statusLabel(run)}
                    {run.touched !== null && run.touched > 0 ? ` · ${t("{n} notes", { n: run.touched })}` : ""}
                  </span>
                </button>
                {open && (
                  <div className={styles.dreamRunBody}>
                    {view.dreamRecordLoading && <div className={styles.dreamsMeta}>{t("Loading…")}</div>}
                    {view.dreamRecordError !== null && <div className={styles.dreamsError}>{view.dreamRecordError}</div>}
                    {run.error !== null && <div className={styles.dreamsError}>{run.error}</div>}
                    {record?.changes.map((change) => (
                      <div key={`${change.action}:${change.file}`} className={styles.dreamChange}>
                        <span className={styles.dreamChangeHead}>
                          {t(MEMORY_DREAM_ACTION_LABEL[change.action])} · {change.file}
                        </span>
                        <span className={styles.dreamChangeReason}>{change.reason}</span>
                        {change.sources.length > 0 && (
                          <span className={styles.dreamSources}>{change.sources.join(" ")}</span>
                        )}
                      </div>
                    ))}
                    {record?.skipped.map((skip) => (
                      <div key={`skip:${skip.file}`} className={styles.dreamChange}>
                        <span className={styles.dreamChangeHead}>
                          {t("Skipped")} · {skip.file}
                        </span>
                        <span className={styles.dreamChangeReason}>{skip.reason}</span>
                      </div>
                    ))}
                    {record?.notDone.map((gap) => (
                      <div key={`gap:${gap.action}`} className={styles.dreamChange}>
                        <span className={styles.dreamChangeHead}>
                          {t("Not done")} · {t(MEMORY_DREAM_ACTION_LABEL[gap.action])}
                        </span>
                        <span className={styles.dreamChangeReason}>{gap.reason}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
