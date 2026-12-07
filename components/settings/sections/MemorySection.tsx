"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { SegmentedControl, TextInput } from "@/components/settings/controls";
import { CronHumanizer } from "@/components/scheduler/CronHumanizer";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import {
  DEFAULT_MEMORY_DREAM_CRON,
  MEMORY_DREAM_RHYTHMS,
  type MemoryDreamRhythm,
} from "@/lib/shared/memory-dream-schedule";
import { SettingsGroup, SettingsRow } from "../rows";

const RHYTHM_LABEL: Record<MemoryDreamRhythm, string> = {
  off: "Off",
  manual: "Only manual",
  scheduled: "On a schedule",
};

export function MemorySection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const memory = config.memory;
  const [cron, setCron] = useState(memory.cron);

  useEffect(() => {
    setCron(memory.cron);
  }, [memory.cron]);

  const setRhythm = (rhythm: MemoryDreamRhythm) => {
    void apply((prev) => ({ ...prev, memory: { ...prev.memory, rhythm } }));
  };

  const commitCron = () => {
    const next = cron.trim() === "" ? DEFAULT_MEMORY_DREAM_CRON : cron.trim();
    setCron(next);
    if (next === memory.cron) return;
    void apply((prev) => ({ ...prev, memory: { ...prev.memory, cron: next } }));
  };

  return (
    <SettingsGroup>
      <SettingsRow
        title={t("Memory")}
        description={t("Let the agent keep notes about you and your work across sessions.")}
      >
        <ToggleSwitch
          on={memory.enabled}
          onChange={(next) => {
            void apply((prev) => ({ ...prev, memory: { ...prev.memory, enabled: next } }));
          }}
          label={t("Memory")}
        />
      </SettingsRow>

      <SettingsRow
        title={t("Dreaming")}
        description={t("Tidying the notes in the background. Notes only ever move to the archive.")}
      >
        <SegmentedControl
          value={memory.rhythm}
          onChange={(next) => setRhythm(next as MemoryDreamRhythm)}
          options={MEMORY_DREAM_RHYTHMS.map((rhythm) => ({
            value: rhythm,
            label: t(RHYTHM_LABEL[rhythm]),
          }))}
          ariaLabel={t("Dreaming")}
        />
      </SettingsRow>

      {memory.rhythm === "scheduled" && (
        <SettingsRow title={t("Cron expression")}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <TextInput
              value={cron}
              onChange={setCron}
              onBlur={commitCron}
              placeholder={DEFAULT_MEMORY_DREAM_CRON}
              mono
            />
            <CronHumanizer cron={cron} previewCount={2} />
          </div>
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
