"use client";

import { useI18n } from "@/hooks/useI18n";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import type { ExperimentalConfig, PiWorkConfig } from "@/lib/shared/config-types";
import { SettingsGroup, SettingsRow } from "../rows";

type ExperimentalKey = keyof ExperimentalConfig;

const ROWS: readonly {
  key: ExperimentalKey;
  titleKey: string;
  descriptionKey: string;
}[] = [
  {
    key: "open_management",
    titleKey: "Open management",
    descriptionKey: "Show the Open management entry in the main view list.",
  },
  {
    key: "mcp_services",
    titleKey: "MCP services",
    descriptionKey: "Show the MCP services entry in the main view list.",
  },
];

export function ExperimentalSection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t } = useI18n();

  return (
    <SettingsGroup>
      {ROWS.map((row) => (
        <SettingsRow
          key={row.key}
          title={t(row.titleKey)}
          description={t(row.descriptionKey)}
        >
          <ToggleSwitch
            on={config.experimental[row.key]}
            onChange={(next) => {
              void apply((prev) => ({
                ...prev,
                experimental: { ...prev.experimental, [row.key]: next },
              }));
            }}
            label={t(row.titleKey)}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}
