"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import {
  formatUserMessageMinimapPreview,
  resolveUserMessageMinimapOverflow,
  USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX,
  USER_MESSAGE_MINIMAP_MIN_ITEMS,
  userMessageMinimapCenteredScrollTop,
  type UserMessageMinimapItem,
  type UserMessageMinimapOverflow,
} from "@/lib/shared/user-message-minimap";
import { useUserMessageMinimapRailOccupied } from "./chat-window/hooks/useUserMessageMinimapRailOccupied";
import styles from "./UserMessageMinimap.module.css";

interface Props {
  items: readonly UserMessageMinimapItem[];
  ready: boolean;
  narrow: boolean;
  onSelect: (item: UserMessageMinimapItem) => void;
  activeVisibleIndex: number | null;
}

const NO_OVERFLOW: UserMessageMinimapOverflow = {
  overflowing: false,
  showTopFade: false,
  showBottomFade: false,
};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

export function UserMessageMinimap({ items, ready, narrow, onSelect, activeVisibleIndex }: Props) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState<UserMessageMinimapOverflow>(NO_OVERFLOW);
  const { occupied, railProps } = useUserMessageMinimapRailOccupied();
  const visible = ready && !narrow && items.length >= USER_MESSAGE_MINIMAP_MIN_ITEMS;

  const measureOverflow = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const next = resolveUserMessageMinimapOverflow({
      scrollTop: viewport.scrollTop,
      clientHeight: viewport.clientHeight,
      scrollHeight: viewport.scrollHeight,
    });
    setOverflow((current) =>
      current.overflowing === next.overflowing &&
      current.showTopFade === next.showTopFade &&
      current.showBottomFade === next.showBottomFade
        ? current
        : next,
    );
  }, []);

  useEffect(() => {
    if (!visible) return;
    measureOverflow();
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [visible, items, measureOverflow]);

  useEffect(() => {
    if (!visible || occupied || !overflow.overflowing || activeVisibleIndex === null) return;
    const viewport = viewportRef.current;
    const tick = viewport?.querySelector<HTMLElement>(`[data-visible-index="${activeVisibleIndex}"]`);
    if (!viewport || !tick) return;
    const viewportRect = viewport.getBoundingClientRect();
    const tickRect = tick.getBoundingClientRect();
    const top = userMessageMinimapCenteredScrollTop({
      itemTop: tickRect.top - viewportRect.top + viewport.scrollTop,
      itemHeight: tickRect.height,
      clientHeight: viewport.clientHeight,
      scrollHeight: viewport.scrollHeight,
    });
    if (Math.abs(top - viewport.scrollTop) < USER_MESSAGE_MINIMAP_EDGE_EPSILON_PX) return;
    viewport.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [activeVisibleIndex, items, occupied, overflow.overflowing, visible]);

  if (!visible) return null;
  return (
    <nav
      className={styles.rail}
      aria-label={t("User message minimap")}
      data-user-message-minimap
      data-occupied={occupied ? "true" : "false"}
      {...railProps}
    >
      <div
        ref={viewportRef}
        className={styles.viewport}
        data-minimap-viewport
        data-overflow={overflow.overflowing ? "true" : "false"}
        data-hide-v-scrollbar
        onScroll={measureOverflow}
      >
        <div className={styles.ticks} role="list">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="listitem"
              aria-label={formatUserMessageMinimapPreview(item.preview, t)}
              className={styles.tick}
              data-minimap-item-id={item.id}
              data-visible-index={item.visibleIndex}
              data-state={item.visibleIndex === activeVisibleIndex ? "active" : "idle"}
              onClick={() => onSelect(item)}
            />
          ))}
        </div>
      </div>
      {overflow.showTopFade && <div aria-hidden className={styles.fadeTop} data-minimap-fade="top" />}
      {overflow.showBottomFade && <div aria-hidden className={styles.fadeBottom} data-minimap-fade="bottom" />}
    </nav>
  );
}
