"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useModalAnimation } from "@/hooks/useModalAnimation";
import { SettingsShell, type PanelGroupSpec } from "@/components/settings/SettingsShell";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { Tooltip } from "@/components/ui/Tooltip";
import { useCwdAlias } from "@/hooks/cwdAliasStore";
import { basenameOf } from "@/lib/shared/cwd-basename";
import { panelTitleId } from "@/lib/shared/panel-title-id";
import { resolvePanelLayout } from "@/lib/shared/panel-layout";
import type { CwdSettingsPanelTarget } from "@/lib/client/cwd-settings-panel-opener";
import type { SessionInfo } from "@/lib/shared/types";
import {
  CWD_SETTINGS_GROUPS,
  sectionsForCwdGroup,
  type CwdSettingsSectionId,
} from "./registry";
import { CWD_SETTINGS_PAGES } from "./pages";
import styles from "./CwdSettingsPanel.module.css";
import modalStyles from "@/components/settings/SettingsModal.module.css";

const WINDOW_STYLE = {
  width: "min(820px, calc(100vw - 40px))",
  height: "min(640px, calc(100vh - 72px))",
  "--panel-rail-width": "200px",
} as CSSProperties;

export function CwdSettingsPanel({
  target,
  onClose,
  onSelectSession,
  narrow = false,
}: {
  target: CwdSettingsPanelTarget;
  onClose: () => void;
  onSelectSession: (session: SessionInfo) => void;
  narrow?: boolean;
}) {
  const { cwd, workspace } = target;
  const [activeSectionId, setActiveSectionId] = useState<CwdSettingsSectionId>(target.section);
  const alias = useCwdAlias(cwd);
  const projectName = alias ?? basenameOf(cwd);

  const { requestClose, backdropStyle, panelStyle } = useModalAnimation({
    isOpen: true,
    onClose,
    backdropAlpha: 0.45,
  });
  const layout = resolvePanelLayout(narrow);

  const groups = useMemo<readonly PanelGroupSpec<CwdSettingsSectionId>[]>(
    () =>
      CWD_SETTINGS_GROUPS.map((group) => ({
        id: group.id,
        labelKey: group.labelKey,
        sections: sectionsForCwdGroup(group.id),
      })),
    [],
  );

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      document.getElementById(panelTitleId(activeSectionId))?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [activeSectionId]);

  const page = CWD_SETTINGS_PAGES[activeSectionId]({ cwd, workspace, onSelectSession });
  const projectLabel = (
    <Tooltip content={cwd} maxWidth={480}>
      <span className={styles.projectName}>{projectName}</span>
    </Tooltip>
  );

  return (
    <div
      style={backdropStyle}
      className={modalStyles.backdrop}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <SettingsShell
        layout={layout}
        groups={groups}
        activeSectionId={activeSectionId}
        onSelectSection={setActiveSectionId}
        onClose={requestClose}
        isDirty={() => false}
        titleIdOf={panelTitleId}
        railTitle={projectLabel}
        navLabelKey="Project settings sections"
        panelStyle={layout.stage === "window" ? { ...panelStyle, ...WINDOW_STYLE } : panelStyle}
      >
        {layout.nav === "switcher" && <p className={styles.projectHeader}>{projectLabel}</p>}
        <SettingsSection titleId={panelTitleId(activeSectionId)}>{page}</SettingsSection>
      </SettingsShell>
    </div>
  );
}
