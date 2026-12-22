"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";
import { useExpansionState } from "./expansion-state";

const OUTPUT_PREVIEW_HEIGHT = 300;

export function CollapsibleToolOutput({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useExpansionState("output", false);
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const clipped = contentHeight !== null && contentHeight > OUTPUT_PREVIEW_HEIGHT;
  const height =
    contentHeight === null ? "auto" : expanded ? contentHeight : Math.min(contentHeight, OUTPUT_PREVIEW_HEIGHT);
  return (
    <div className="shell-output">
      <div
        className="shell-output__clip"
        data-collapsed={clipped && !expanded ? "true" : "false"}
        style={{
          height,
          transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
        }}
      >
        <div ref={contentRef}>{children}</div>
      </div>
      {clipped && !expanded && (
        <button type="button" className="shell-output__mask" aria-label={t("Expand")} onClick={() => setExpanded(true)}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      )}
    </div>
  );
}
