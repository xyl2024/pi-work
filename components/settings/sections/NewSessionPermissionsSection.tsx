"use client";

import { useI18n } from "@/hooks/useI18n";
import { SandboxPolicySelect } from "@/components/sandbox/SandboxPolicySelect";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { SettingsGroup, SettingsRow } from "../rows";

export function NewSessionPermissionsSection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t } = useI18n();

  return (
    <SettingsGroup>
      <SettingsRow
        stacked
        title={t("New session permissions")}
        description={t("What a new session starts with. Sessions already open keep the permission they were given.")}
      >
        <SandboxPolicySelect
          variant="field"
          value={config.new_session_sandbox}
          onChange={(next) => {
            void apply((prev) => ({ ...prev, new_session_sandbox: next }));
          }}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}
