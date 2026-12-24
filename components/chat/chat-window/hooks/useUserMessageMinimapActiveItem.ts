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
  const listenerContainerRef = useRef<HTMLDivElement | null>(null);

  const measure = useCallback(() => {
    const container = scrollContainerRef.current;
    const currentItems = itemsRef.current;
    if (!container) {
      setActiveVisibleIndex(null);
      return;
    }
    const followingNow = followingRef.current;
    const active = resolveActiveUserMessageMinimapItem(currentItems, {
      scrollTop: container.scrollTop,
      clientHeight: container.clientHeight,
      following: followingNow,
      rows: followingNow ? [] : measureRows(container, currentItems),
    });
    setActiveVisibleIndex(active ? active.visibleIndex : null);
  }, [scrollContainerRef]);

  const schedule = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      measure();
    });
  }, [measure]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (listenerContainerRef.current === container) return;
    listenerContainerRef.current?.removeEventListener("scroll", schedule);
    listenerContainerRef.current = container;
    if (!container) return;
    container.addEventListener("scroll", schedule, { passive: true });
    schedule();
  });

  useEffect(
    () => () => {
      listenerContainerRef.current?.removeEventListener("scroll", schedule);
      listenerContainerRef.current = null;
    },
    [schedule],
  );

  useEffect(() => {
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

  return activeVisibleIndex;
}
