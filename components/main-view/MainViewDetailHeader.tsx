"use client";

import type { ReactNode } from "react";
import { MainViewBackButton } from "@/components/panels/MainViewBackButton";
import { Tooltip } from "@/components/ui/Tooltip";
import styles from "./main-view.module.css";

export interface MainViewDetailHeaderProps {
  title: string;
  onBack?: (() => void) | null;
  icon?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  mono?: boolean;
}

export function MainViewDetailHeader({
  title,
  onBack = null,
  icon = null,
  badge = null,
  actions = null,
  meta = null,
  mono = false,
}: MainViewDetailHeaderProps) {
  return (
    <div className={styles.detailHeader}>
      <div className={styles.detailRow}>
        {onBack !== null && <MainViewBackButton onBack={onBack} />}
        {icon !== null && <span className={styles.detailIcon}>{icon}</span>}
        <Tooltip content={title}>
          <span
            className={mono ? `${styles.detailTitle} ${styles.detailMono}` : styles.detailTitle}
          >
            {title}
          </span>
        </Tooltip>
        {badge !== null && <span className={styles.detailBadge}>{badge}</span>}
        {actions !== null && <div className={styles.detailActions}>{actions}</div>}
      </div>
      {meta !== null && <div className={styles.detailMeta}>{meta}</div>}
    </div>
  );
}
