"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, MouseEventHandler, ReactNode, Ref } from "react";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";

export function AnimatedPopover({
  open,
  style,
  maxHeight,
  role,
  inertWhenClosed = false,
  className,
  panelRef,
  onMouseEnter,
  onMouseLeave,
  children,
}: {
  open: boolean;
  style?: CSSProperties;
  maxHeight?: number;
  role?: string;
  inertWhenClosed?: boolean;
  className?: string;
  panelRef?: Ref<HTMLDivElement>;
  onMouseEnter?: MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: MouseEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const [scrolled, setScrolled] = useState(false);

  const targetHeight = contentHeight === null ? 0 : Math.min(contentHeight, maxHeight ?? Infinity);
  const settled = contentHeight === null || contentHeight <= (maxHeight ?? Infinity) || scrolled;

  useEffect(() => {
    if (!open) {
      setScrolled(false);
      return;
    }
    if (contentHeight !== null && maxHeight !== undefined && contentHeight > maxHeight) {
      const id = window.setTimeout(() => setScrolled(true), 260);
      return () => window.clearTimeout(id);
    }
  }, [open, contentHeight, maxHeight]);

  return (
    <div
      ref={panelRef}
      role={role}
      className={className}
      aria-hidden={!open}
      inert={inertWhenClosed && !open ? true : undefined}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        ...style,
        height: open ? targetHeight : 0,
        overflow: !open || !settled ? "hidden" : "auto",
        opacity: open ? 1 : 0,
        pointerEvents: open ? "auto" : "none",
        transition: allowAnim
          ? "height var(--dur-slow) var(--ease-standard), opacity var(--dur-base) var(--ease-standard)"
          : "none",
      }}
    >
      <div ref={contentRef} style={{ display: "flex", flexDirection: "column" }}>
        {children}
      </div>
    </div>
  );
}
