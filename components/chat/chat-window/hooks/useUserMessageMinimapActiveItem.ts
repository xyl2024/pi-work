"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  resolveActiveUserMessageMinimapItem,
  type UserMessageMinimapItem,
  type UserMessageMinimapRow,
} from "@/lib/shared/user-message-minimap";

export interface UseUserMessageMinimapActiveItemOptions {
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  items: readonly UserMessageMinimapItem[];
  following: boolean;
}

function measureRows(container: HTMLDivElement, items: readonly UserMessageMinimapItem[]): UserMessageMinimapRow[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const rows: UserMessageMinimapRow[] = [];
  const containerTop = container.getBoundingClientRect().top;
  const scrollTop = container.scrollTop;
  for (const element of container.querySelectorAll<HTMLElement>("[data-entry-id]")) {
    const item = byId.get(element.dataset.entryId ?? "");
    if (!item) continue;
    const rect = element.getBoundingClientRect();
    rows.push({
      visibleIndex: item.visibleIndex,
      top: rect.top - containerTop + scrollTop,
      bottom: rect.bottom - containerTop + scrollTop,
    });
  }
  return rows;
}

export function useUserMessageMinimapActiveItem({
  scrollContainerRef,
  items,
  following,
}: UseUserMessageMinimapActiveItemOptions): number | null {
  const [activeVisibleIndex, setActiveVisibleIndex] = useState<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const followingRef = useRef(following);
  followingRef.current = following;
  const frameRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    const container = scrollContainerRef.current;
    const currentItems = itemsRef.current;
    if (!container) {
      setActiveVisibleIndex(null);
      return;
    }
    const active = resolveActiveUserMessageMinimapItem(currentItems, {
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      following: false,
      rows: measureRows(container, currentItems),
    });
    setActiveVisibleIndex(active ? active.visibleIndex : null);
  }, [scrollContainerRef]);

  const schedule = useCallback(() => {
    if (followingRef.current || frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      if (followingRef.current) return;
      measure();
    });
  }, [measure]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.addEventListener("scroll", schedule, { passive: true });
    return () => container.removeEventListener("scroll", schedule);
  }, [scrollContainerRef, schedule]);

  useEffect(() => {
    if (following) return;
    schedule();
  }, [following, items, schedule]);

  useEffect(
    () => () => {
      if (frameRef.current === null) return;
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    },
    [],
  );

  if (following) return items.length > 0 ? items[items.length - 1].visibleIndex : null;
  return activeVisibleIndex;
}
