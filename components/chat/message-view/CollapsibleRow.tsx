"use client";

import type { CSSProperties, ReactNode } from "react";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";

const ROW_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 7,
  padding: "4px 8px",
  cursor: "pointer",
  fontFamily: "var(--font-sans)",
  fontSize: 12,
  color: "var(--text-muted)",
  minWidth: 0,
};

function RowChevron({ expanded }: { expanded: boolean }) {
  return (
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
      style={{
        flexShrink: 0,
        transform: expanded ? "rotate(180deg)" : "none",
        transition: "transform var(--dur-base)",
      }}
    >
      <polyline points="2 3.5 5 6.5 8 3.5" />
    </svg>
  );
}

interface Props {
  expanded: boolean;
  onToggle: () => void;
  rowClassName?: string;
  style?: CSSProperties;
  panel: ReactNode;
  children: ReactNode;
}

export function CollapsibleRow({ expanded, onToggle, rowClassName, style, panel, children }: Props) {
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const handleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) return;
    onToggle();
  };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle();
    }
  };

  return (
    <div style={style}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        className={rowClassName ? `tool-row ${rowClassName}` : "tool-row"}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        style={ROW_STYLE}
      >
        {children}
        <RowChevron expanded={expanded} />
      </div>
      <div
        style={{
          height: contentHeight ?? (expanded ? "auto" : 0),
          overflow: "hidden",
          transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
        }}
      >
        <div ref={contentRef} style={{ overflow: "hidden" }}>
          {expanded && panel}
        </div>
      </div>
    </div>
  );
}
