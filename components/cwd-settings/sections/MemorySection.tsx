"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "@/components/ui/Toast";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { SettingsNote, SettingsRow } from "@/components/settings/rows";
import { useInstantSave } from "@/hooks/useInstantSave";
import { usePolledJson } from "@/hooks/usePolledJson";
import styles from "../CwdSettingsPanel.module.css";

export const GLOBAL_MEMORY_REFRESH_MS = 5000;

interface MemoryCwdState {
  cwd: string;
  enabled: boolean;
  globalEnabled: boolean;
}

async function writeMemoryCwd(cwd: string, enabled: boolean): Promise<MemoryCwdState> {
  const res = await fetch("/api/memory/cwd", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd, enabled }),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<MemoryCwdState> & { error?: string };
  if (res.ok) return { cwd, enabled, globalEnabled: body.globalEnabled === true };
  throw new Error(body.error ?? `HTTP ${res.status}`);
}

export function MemorySection({ cwd }: { cwd: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const polled = usePolledJson<MemoryCwdState>(
    `/api/memory/cwd?cwd=${encodeURIComponent(cwd)}`,
    GLOBAL_MEMORY_REFRESH_MS,
  );
  const [remote, setRemote] = useState<MemoryCwdState | null>(null);
  const loadFailureReported = useRef(false);

  useEffect(() => {
    if (polled.value !== null) setRemote(polled.value);
  }, [polled.value]);

  const memory = useInstantSave<boolean>({
    initial: false,
    stored: remote?.enabled,
    write: async (enabled) => setRemote(await writeMemoryCwd(cwd, enabled)),
    report: (error) => {
      const detail = error instanceof Error && error.message ? error.message : undefined;
      toast.show({ kind: "error", message: t("Failed to save memory setting"), description: detail });
    },
  });

  useEffect(() => {
    if (!polled.failed || loadFailureReported.current) return;
    loadFailureReported.current = true;
    toast.show({ kind: "error", message: t("Failed to load memory settings") });
  }, [polled.failed, toast, t]);

  const globalEnabled = remote?.globalEnabled === true;
  const on = globalEnabled && memory.value;

  return (
    <div className={styles.section}>
      <SettingsRow
        title={t("Memory")}
        description={t("Let the agent keep notes about you and your work across sessions.")}
      >
        <ToggleSwitch
          on={on}
          disabled={!globalEnabled || remote === null}
          onChange={(next) => memory.set(next)}
          label={t("Memory")}
        />
      </SettingsRow>
      {!globalEnabled && <SettingsNote>{t("Turn memory on in Settings first")}</SettingsNote>}
    </div>
  );
}
