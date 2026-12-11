"use client";

import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ICONS, type IconName } from "@/components/ui/icons";
import { Tooltip } from "@/components/ui/Tooltip";
import type { PanelLayout } from "@/lib/shared/panel-layout";
import styles from "./SettingsModal.module.css";

export interface PanelSectionSpec<SId extends string> {
  id: SId;
  labelKey: string;
  icon: IconName;
}

export interface PanelGroupSpec<SId extends string> {
  id: string;
  labelKey: string;
  sections: readonly PanelSectionSpec<SId>[];
}

export interface SettingsShellProps<SId extends string> {
  layout: PanelLayout;
  groups: readonly PanelGroupSpec<SId>[];
  activeSectionId: SId;
  onSelectSection: (id: SId) => void;
  onClose: () => void;
  isDirty: (id: SId) => boolean;
  titleIdOf: (id: SId) => string;
  railTitle?: ReactNode;
  railTitleKey?: string;
  navLabelKey?: string;
  panelStyle?: CSSProperties;
  panelClassName?: string;
  children?: ReactNode;
}

export function SettingsShell<SId extends string>({
  layout,
  groups,
  activeSectionId,
  onSelectSection,
  onClose,
  isDirty,
  titleIdOf,
  railTitle,
  railTitleKey = "Settings",
  navLabelKey = "Settings sections",
  panelStyle,
  panelClassName,
  children,
}: SettingsShellProps<SId>) {
  const { t } = useI18n();
  const sections = groups.flatMap((group) => group.sections);
  const activeSection = sections.find((section) => section.id === activeSectionId) ?? sections[0];
  if (!activeSection) throw new Error("panel shell: no section to render");
  const titleId = titleIdOf(activeSection.id);
  const navLabel = t(navLabelKey);

  const dirtyDot = () => (
    <Tooltip content={t("Unsaved changes")}>
      <span aria-hidden="true" className={styles.dirtyDot} />
    </Tooltip>
  );

  const rail =
    layout.nav === "rail" ? (
      <aside className={styles.rail}>
        <div className={styles.railTitle}>{railTitle ?? t(railTitleKey)}</div>
        <nav className={styles.nav} aria-label={navLabel} data-scroll-side>
          {groups.map((group) => (
            <div key={group.id} className={styles.group}>
              <div className={styles.groupLabel}>{t(group.labelKey)}</div>
              {group.sections.map((section) => {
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

  const title =
    layout.nav === "switcher" ? (
      <>
        <h2 id={titleId} tabIndex={-1} className="sr-only">
          {t(activeSection.labelKey)}
        </h2>
        <select
          aria-label={navLabel}
          className={styles.sectionSwitcher}
          value={activeSectionId}
          onChange={(event) => onSelectSection(event.target.value as SId)}
        >
          {groups.map((group) => (
            <optgroup key={group.id} label={t(group.labelKey)}>
              {group.sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {t(section.labelKey)}
                  {isDirty(section.id) ? " •" : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </>
    ) : (
      <h2 id={titleId} tabIndex={-1} className={styles.pageTitle}>
        {t(activeSection.labelKey)}
      </h2>
    );

  return (
    <div
      style={panelStyle}
      className={[styles.panel, panelClassName].filter(Boolean).join(" ")}
      data-settings-layout={layout.stage}
    >
      {rail}
      <div className={styles.content}>
        <header className={styles.contentHeader}>
          {title}
          <button onClick={onClose} className={styles.close} aria-label={t("Close")}>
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
