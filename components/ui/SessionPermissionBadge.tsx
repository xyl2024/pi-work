"use client";

import { useI18n } from "@/hooks/useI18n";
import { useSandboxCapability } from "@/hooks/useSandboxCapability";
import { useSessionSandboxPolicy } from "@/hooks/sandboxPolicyStore";
import {
  SANDBOX_MODE_LABEL,
  sandboxBadgeOf,
  type SandboxPolicy,
} from "@/lib/shared/sandbox-policy";
import { sandboxModeChoice } from "@/lib/shared/sandbox-capability";
import { ICONS } from "./icons";
import { Tooltip } from "./Tooltip";
import { FULL_ACCESS_RED } from "./permission-mode-colors";

interface Props {
  sessionId: string | null;
  fallbackPolicy?: SandboxPolicy;
  fallbackBackground?: boolean;
}

export function SessionPermissionBadge({
  sessionId,
  fallbackPolicy,
  fallbackBackground,
}: Props) {
  const { t } = useI18n();
  const capability = useSandboxCapability();
  const { policy } = useSessionSandboxPolicy(sessionId, fallbackPolicy, fallbackBackground);
  const badge = sandboxBadgeOf(policy);
  if (!badge) return null;

  const color = badge === "full-access" ? FULL_ACCESS_RED : "var(--text-muted)";
  const label = t(SANDBOX_MODE_LABEL[policy.mode]);
  const description = badge === "full-access"
    ? t("This session can write anywhere and never asks.")
    : t("This session can read but not write.");
  const note = sandboxModeChoice(capability, policy.mode).note;

  return (
    <Tooltip
      content={
        <div style={{ display: "flex", flexDirection: "column", gap: 3, maxWidth: 240 }}>
          <span style={{ fontWeight: 600 }}>{label}</span>
          <span>{description}</span>
          {note !== null && <span>{t(note)}</span>}
        </div>
      }
    >
      <span
        aria-label={label}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 15,
          height: 15,
          flexShrink: 0,
          borderRadius: "var(--radius-xs)",
          background: `color-mix(in srgb, ${color} 16%, transparent)`,
          color,
        }}
      >
        <ICONS.shield size={10} strokeWidth={2} />
      </span>
    </Tooltip>
  );
}
