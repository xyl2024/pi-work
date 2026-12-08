"use client";

import type { ReactNode } from "react";
import { useMainViewRowNav } from "./useMainViewListNav";
import { Tooltip } from "@/components/ui/Tooltip";
import styles from "./main-view.module.css";

export interface MainViewListRowDot {
  color: string;
  label?: string;
}

export interface MainViewListRowProps {
  id: string;
  name: string;
  nameSuffix?: ReactNode;
  description?: ReactNode | null;
  dot?: MainViewListRowDot | null;
  leading?: ReactNode;
  trailing?: ReactNode;
  tooltip?: string | null;
  mono?: boolean;
}

export function MainViewListRow({
  id,
  name,
  nameSuffix = null,
  description = null,
  dot = null,
  leading = null,
  trailing = null,
  tooltip = null,
  mono = false,
}: MainViewListRowProps) {
  const nav = useMainViewRowNav();
  const selected = nav !== null && nav.selectedId === id;

  return (
    <Tooltip content={tooltip ?? undefined}>
      <div
        role="button"
        data-hit="44"
        data-hit-surface
        tabIndex={0}
        aria-pressed={selected}
        data-main-view-row={id}
        onClick={() => nav?.select(id)}
        onKeyDown={(event) => nav?.onRowKeyDown(id, event)}
        className={selected ? `${styles.row} ${styles.rowSelected}` : styles.row}
      >
        {leading !== null && <span className={styles.rowLeading}>{leading}</span>}
        {dot !== null && (
          <span
            role="img"
            aria-label={dot.label}
            className={styles.rowDot}
            style={{ background: dot.color }}
          />
        )}
        <span className={styles.rowBody}>
          <span className={styles.rowHead}>
            <span className={mono ? `${styles.rowName} ${styles.rowMono}` : styles.rowName}>{name}</span>
            {nameSuffix !== null && <span className={styles.rowNameSuffix}>{nameSuffix}</span>}
          </span>
          {description !== null && <span className={styles.rowDescription}>{description}</span>}
        </span>
        {trailing !== null && (
          <span className={styles.rowTrailing} onKeyDown={(event) => event.stopPropagation()}>
            {trailing}
          </span>
        )}
      </div>
    </Tooltip>
  );
}
