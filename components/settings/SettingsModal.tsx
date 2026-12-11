"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useModalAnimation } from "@/hooks/useModalAnimation";
import { setSettings, useSettings } from "@/hooks/settingsStore";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { UNSAVED_CHANGES_CONFIRM_KEY, selectIsDirty, selectSectionLeave } from "@/lib/shared/settings-unsaved";
import { DEFAULT_SETTINGS_SECTION_ID, SETTINGS_GROUPS, sectionsForGroup, type SettingsSectionId } from "./registry";
import { readLastSettingsSection, writeLastSettingsSection } from "@/lib/client/last-settings-section";
import { createSettingsPageCache } from "@/lib/client/settings-page-cache";
import { resolvePanelLayout } from "@/lib/shared/panel-layout";
import { panelTitleId } from "@/lib/shared/panel-title-id";
import { useSettingsWrite } from "./use-settings-write";
import { useUnsavedChanges, type DirtyReporter } from "./use-unsaved-changes";
import { SETTINGS_PAGES } from "./pages";
import { SettingsSection } from "./SettingsSection";
import { SettingsShell, type PanelGroupSpec } from "./SettingsShell";
import styles from "./SettingsModal.module.css";

export function SettingsModal({
  onClose,
  onProfileSaved,
  narrow = false,
}: {
  onClose: () => void;
  onProfileSaved?: () => void;
  narrow?: boolean;
}) {
  const { t } = useI18n();
  const config = useSettings();
  const [reloading, setReloading] = useState(true);
  const pageCache = useMemo(() => createSettingsPageCache(), []);

  const unsaved = useUnsavedChanges();
  const { markDirty, markSaved, closeConfirmKey, reload: reloadUnsaved } = unsaved;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d: PiWorkConfig) => {
        if (cancelled) return;
        setSettings(d);
        reloadUnsaved();
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setReloading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadUnsaved]);

  const loading = reloading && config === null;

  const { apply } = useSettingsWrite();

  const reportDirty = useCallback<DirtyReporter>(
    (key, dirty) => {
      if (dirty) markDirty(key);
      else markSaved(key);
    },
    [markDirty, markSaved],
  );

  const [activeSectionId, setActiveSectionId] = useState<SettingsSectionId>(
    () => readLastSettingsSection() ?? DEFAULT_SETTINGS_SECTION_ID,
  );

  const goToSection = useCallback(
    (target: SettingsSectionId) => {
      const decision = selectSectionLeave(unsaved, activeSectionId, target);
      if (decision.kind === "confirm" && !window.confirm(t(UNSAVED_CHANGES_CONFIRM_KEY))) {
        return;
      }
      if (decision.kind === "confirm") markSaved(decision.key);
      if (target !== activeSectionId) {
        writeLastSettingsSection(target);
        setActiveSectionId(target);
      }
    },
    [activeSectionId, markSaved, t, unsaved],
  );

  const shouldConfirm = useCallback(() => {
    return closeConfirmKey ? t(closeConfirmKey) : true;
  }, [closeConfirmKey, t]);
  const { requestClose, backdropStyle, panelStyle } = useModalAnimation({
    isOpen: true,
    onClose,
    shouldConfirm,
  });

  const layout = resolvePanelLayout(narrow);

  if (loading || !config) {
    return (
      <div
        style={backdropStyle}
        className={styles.backdrop}
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
        <div style={panelStyle}>
          <div className={`${styles.status} ${loading ? "" : styles.statusError}`} data-settings-layout={layout.stage}>
            {loading ? t("Loading...") : t("Failed to load settings")}
          </div>
        </div>
      </div>
    );
  }

  const groups: readonly PanelGroupSpec<SettingsSectionId>[] = SETTINGS_GROUPS.map((group) => ({
    id: group.id,
    labelKey: group.labelKey,
    sections: sectionsForGroup(group.id),
  }));

  const page = SETTINGS_PAGES[activeSectionId]({
    config,
    apply,
    reportDirty,
    onProfileSaved,
    pageCache,
  });

  return (
    <div
      style={backdropStyle}
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <SettingsShell
        layout={layout}
        groups={groups}
        activeSectionId={activeSectionId}
        onSelectSection={goToSection}
        onClose={requestClose}
        isDirty={(id) => selectIsDirty(unsaved, id)}
        titleIdOf={panelTitleId}
        panelStyle={panelStyle}
      >
        <SettingsSection titleId={panelTitleId(activeSectionId)}>{page}</SettingsSection>
      </SettingsShell>
    </div>
  );
}
