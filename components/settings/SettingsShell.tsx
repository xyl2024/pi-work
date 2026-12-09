"use client";

import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ICONS } from "@/components/ui/icons";
import { Tooltip } from "@/components/ui/Tooltip";
import type { SettingsLayout } from "@/lib/shared/settings-layout";
import {
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  sectionsForGroup,
  type SettingsSectionId,
} from "./registry";
import { settingsPageTitleId } from "./SettingsSection";
import styles from "./SettingsModal.module.css";

export interface SettingsShellProps {
  layout: SettingsLayout;
  activeSectionId: SettingsSectionId;
  onSelectSection: (id: SettingsSectionId) => void;
  onClose: () => void;
  isDirty: (id: SettingsSectionId) => boolean;
  panelStyle?: CSSProperties;
  children?: ReactNode;
}

export function SettingsShell({
  layout,
  activeSectionId,
  onSelectSection,
  onClose,
  isDirty,
  panelStyle,
  children,
}: SettingsShellProps) {
  const { t } = useI18n();
  const activeSection = SETTINGS_SECTIONS.find((section) => section.id === activeSectionId)
    ?? SETTINGS_SECTIONS[0];
  const titleId = settingsPageTitleId(activeSection.id);

  const dirtyDot = () => (
    <Tooltip content={t("Unsaved changes")}>
      <span
        aria-hidden="true"
        className={styles.dirtyDot}
      />
    </Tooltip>
  );

  const rail = layout.nav === "rail" ? (
    <aside className={styles.rail}>
      <div className={styles.railTitle}>{t("Settings")}</div>
      <nav className={styles.nav} aria-label={t("Settings sections")} data-scroll-side>
        {SETTINGS_GROUPS.map((group) => (
          <div key={group.id} className={styles.group}>
            <div className={styles.groupLabel}>{t(group.labelKey)}</div>
            {sectionsForGroup(group.id).map((section) => {
              const active = activeSectionId === section.id;
              const Icon = ICONS[section.icon];
              return (
                <button
                  key={section.id}
                  onClick={() => onSelectSection(section.id)}
                  aria-current={active ? "page" : undefined}
                  className={[styles.navItem, active ? styles.navItemActive : ""].filter(Boolean).join(" ")}
                >
                  <span className={styles.navIcon} aria-hidden="true">
                    <Icon size={15} />
                  </span>
                  <span className={styles.navLabel}>{t(section.labelKey)}</span>
                  {isDirty(section.id) && dirtyDot()}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  ) : null;

  const title = layout.nav === "switcher" ? (
    <>
      <h2 id={titleId} className="sr-only">{t(activeSection.labelKey)}</h2>
      <select
        aria-label={t("Settings sections")}
        className={styles.sectionSwitcher}
        value={activeSectionId}
        onChange={(event) => onSelectSection(event.target.value as SettingsSectionId)}
      >
        {SETTINGS_GROUPS.map((group) => (
          <optgroup key={group.id} label={t(group.labelKey)}>
            {sectionsForGroup(group.id).map((section) => (
              <option key={section.id} value={section.id}>
                {t(section.labelKey)}{isDirty(section.id) ? " •" : ""}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </>
  ) : (
    <h2 id={titleId} className={styles.pageTitle}>{t(activeSection.labelKey)}</h2>
  );

  return (
    <div style={panelStyle} className={styles.panel} data-settings-layout={layout.stage}>
      {rail}
      <div className={styles.content}>
        <header className={styles.contentHeader}>
          {title}
          <button
            onClick={onClose}
            className={styles.close}
            aria-label={t("Close")}
          >
            <ICONS.close size={16} />
          </button>
        </header>
        <div key={activeSectionId} data-scroll-wide className={styles.scroll}>
          {children}
        </div>
      </div>
    </div>
  );
}
