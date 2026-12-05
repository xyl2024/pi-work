"use client";

import { useI18n } from "@/hooks/useI18n";
import { useSandboxCapability } from "@/hooks/useSandboxCapability";
import { sandboxCapabilityDiagnostic } from "@/lib/shared/sandbox-capability";
import { SettingsGroup, SettingsRow } from "../rows";

const GITHUB_URL = "https://github.com/xyl2024/pi-work";

export function AboutSection() {
  const { t } = useI18n();
  const appVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown";
  const piVersion = process.env.NEXT_PUBLIC_PI_VERSION ?? "unknown";
  const capability = useSandboxCapability();

  return (
    <>
      <SettingsGroup>
        <SettingsRow title={t("Pi Work version")}>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" }}>
            v{appVersion}
          </span>
        </SettingsRow>
        <SettingsRow title={t("Pi version")}>
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" }}>
            v{piVersion}
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("Sandbox")}
          description={t("The layer that confines commands on this device, and what it does not keep out.")}
        >
          <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)" }}>
            {capability === null ? "—" : sandboxCapabilityDiagnostic(capability)}
          </span>
        </SettingsRow>
        <SettingsRow
          title={t("GitHub repository")}
          description={t("View source code and report issues on GitHub.")}
        >
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            style={{ color: "var(--accent)", fontSize: 12, textDecoration: "none" }}
          >
            {GITHUB_URL.replace("https://", "")}
          </a>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
