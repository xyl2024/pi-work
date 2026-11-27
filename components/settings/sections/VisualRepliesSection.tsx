"use client";

import { useI18n } from "@/hooks/useI18n";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { SettingsGroup, SettingsRow } from "../rows";

export function VisualRepliesSection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const enabled = config.visual_replies.enabled;

  return (
    <SettingsGroup>
      <SettingsRow
        title={t("Visual replies")}
        description={t("Charts, compare cards and tappable options in answers; applies to new sessions.")}
      >
        <ToggleSwitch
          on={enabled}
          onChange={(next) => {
            void apply((prev) => ({ ...prev, visual_replies: { enabled: next } }));
          }}
          label={t("Visual replies")}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}
