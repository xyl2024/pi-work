"use client";

import type { ReactNode } from "react";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";
import { useExpansionState } from "./message-view/expansion-state";
import styles from "./DividerShell.module.css";

interface Props {
  icon: ReactNode;
  title: string;
  note?: ReactNode;
  collapsedLabel: string;
  expandedLabel: string;
  children: ReactNode;
  expansionKey?: string;
}

export function DividerShell({ icon, title, note, collapsedLabel, expandedLabel, children, expansionKey }: Props) {
  const [expanded, setExpanded] = useExpansionState(expansionKey ?? null, false);
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const toggle = () => setExpanded((value) => !value);

  return (
    <div role="note" className={expanded ? `${styles.divider} ${styles.dividerExpanded}` : styles.divider}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        aria-label={expanded ? expandedLabel : collapsedLabel}
        className={styles.header}
      >
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
        <span className={styles.title}>{title}</span>
        {note !== undefined && note !== null && <span className={styles.note}>{note}</span>}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="var(--text-dim)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={expanded ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
        >
          <polyline points="2 3.5 5 6.5 8 3.5" />
        </svg>
      </button>

      <div
        style={{
          height: contentHeight ?? 0,
          overflow: "hidden",
          transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
        }}
      >
        <div ref={contentRef} className={styles.content}>
          {expanded && children}
        </div>
      </div>
    </div>
  );
}
