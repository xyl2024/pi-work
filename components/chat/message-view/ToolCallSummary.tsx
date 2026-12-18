"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { fitStartEllipsis } from "@/lib/client/summary-ellipsis";
import { Tooltip } from "@/components/ui/Tooltip";

const SUMMARY_STYLE: React.CSSProperties = {
  flex: "0 1 auto",
  minWidth: 0,
  color: "var(--text-dim)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const MEASURE_STYLE: React.CSSProperties = {
  position: "absolute",
  left: 0,
  top: 0,
  width: "max-content",
  whiteSpace: "nowrap",
  visibility: "hidden",
  pointerEvents: "none",
};

function availableWidth(row: HTMLElement, self: HTMLElement): number {
  const style = getComputedStyle(row);
  const gap = parseFloat(style.columnGap) || 0;
  const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  let used = gap * Math.max(0, row.children.length - 1);
  for (const child of Array.from(row.children)) {
    if (child === self) continue;
    used += child.getBoundingClientRect().width;
  }
  return Math.max(0, row.clientWidth - padding - used - 1);
}

export function ToolCallSummary({
  text,
  overflow,
  title,
  children,
}: {
  text: string;
  overflow: "start" | "end";
  title?: string;
  children?: ReactNode;
}) {
  const selfRef = useRef<HTMLSpanElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [display, setDisplay] = useState(text);

  useEffect(() => {
    if (overflow !== "start") {
      setDisplay(text);
      return;
    }
    const self = selfRef.current;
    const measureEl = measureRef.current;
    const row = self?.closest<HTMLElement>(".tool-row") ?? null;
    if (!self || !measureEl || !row) return;
    const measure = (value: string) => {
      measureEl.textContent = value;
      return measureEl.getBoundingClientRect().width;
    };
    const update = () => setDisplay(fitStartEllipsis(text, availableWidth(row, self), measure));
    const observer = new ResizeObserver(update);
    observer.observe(row);
    for (const child of Array.from(row.children)) {
      if (child !== self) observer.observe(child);
    }
    update();
    return () => observer.disconnect();
  }, [text, overflow]);

  return (
    <Tooltip content={title}>
      <span ref={selfRef} style={SUMMARY_STYLE}>
        <span ref={measureRef} aria-hidden style={MEASURE_STYLE} />
        {children ?? display}
      </span>
    </Tooltip>
  );
}
