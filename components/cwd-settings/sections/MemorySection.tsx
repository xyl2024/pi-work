"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { SettingsNote, SettingsRow } from "@/components/settings/rows";
import { setSettings, useEnsureSettings } from "@/hooks/settingsStore";
import { useInstantSaveValue } from "@/hooks/useInstantSave";
import { usePolledJson } from "@/hooks/usePolledJson";
import { createInstantSave } from "@/lib/client/instant-save";
import { useCwdSettingsPanelTarget } from "@/lib/client/cwd-settings-panel-opener";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import styles from "../CwdSettingsPanel.module.css";

export const GLOBAL_MEMORY_REFRESH_MS = 5000;

interface MemoryCwdState {
  enabled: boolean;
  globalEnabled: boolean;
}

async function readMemoryCwd(cwd: string): Promise<MemoryCwdState> {
  const res = await fetch(`/api/memory/cwd?cwd=${encodeURIComponent(cwd)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as MemoryCwdState;
}

async function writeMemoryCwd(cwd: string, enabled: boolean): Promise<void> {
  const res = await fetch("/api/memory/cwd", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, enabled }),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error ?? `HTTP ${res.status}`);
}

export function MemorySection() {
  const { t } = useI18n();
  const toast = useToast();
  const cwd = useCwdSettingsPanelTarget()?.cwd ?? null;
  const settings = useEnsureSettings();
  const polled = usePolledJson<PiWorkConfig>("/api/settings", GLOBAL_MEMORY_REFRESH_MS);

  useEffect(() => {
    if (polled.value) setSettings(polled.value);
  }, [polled.value]);

  const translate = useRef(t);
  translate.current = t;
  const notify = useRef(toast);
  notify.current = toast;

  const report = useCallback((messageKey: string, error: unknown) => {
    const detail = error instanceof Error && error.message ? error.message : undefined;
    notify.current.show({ kind: "error", message: translate.current(messageKey), description: detail });
  }, []);

  const reportSaveFailure = useCallback(
    (error: unknown) => report("Failed to save memory setting", error),
    [report],
  );

  const saver = useMemo(
    () =>
      createInstantSave<boolean>({
        initial: false,
        write: (enabled) => (cwd === null ? Promise.resolve() : writeMemoryCwd(cwd, enabled)),
        report: reportSaveFailure,
      }),
    [cwd, reportSaveFailure],
  );

  const snapshot = useInstantSaveValue(saver);
  const [remote, setRemote] = useState<MemoryCwdState | null>(null);

  useEffect(() => () => saver.dispose(), [saver]);

  useEffect(() => {
    if (remote === null) return;
    saver.reset(remote.enabled);
  }, [saver, remote]);

  const globalEnabled = settings !== null ? settings.memory.enabled === true : remote?.globalEnabled === true;

  useEffect(() => {
    if (cwd === null) return;
    let cancelled = false;
    readMemoryCwd(cwd)
      .then((next) => {
        if (!cancelled) setRemote(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) report("Failed to load memory settings", error);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, globalEnabled, report]);

  const on = globalEnabled && snapshot.value;

  return (
    <div className={styles.section}>
      <SettingsRow
        title={t("Memory")}
        description={t("Let the agent keep notes about you and your work across sessions.")}
      >
        <ToggleSwitch
          on={on}
          disabled={!globalEnabled || remote === null}
          onChange={(next) => saver.set(next)}
          label={t("Memory")}
        />
      </SettingsRow>
      {!globalEnabled && <SettingsNote>{t("Turn memory on in Settings first")}</SettingsNote>}
    </div>
  );
}
