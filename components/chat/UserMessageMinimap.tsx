"use client";

import { useCallback, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Tooltip } from "@/components/ui/Tooltip";
import { useI18n } from "@/hooks/useI18n";
import {
  formatUserMessageMinimapPreview,
  USER_MESSAGE_MINIMAP_MIN_ITEMS,
  type UserMessageMinimapItem,
} from "@/lib/shared/user-message-minimap";
import styles from "./UserMessageMinimap.module.css";

interface Props {
  items: readonly UserMessageMinimapItem[];
  ready: boolean;
  narrow: boolean;
  onSelect: (item: UserMessageMinimapItem) => void;
  activeVisibleIndex: number | null;
  onOccupiedChange?: (occupied: boolean) => void;
}

export function UserMessageMinimap({ items, ready, narrow, onSelect, activeVisibleIndex, onOccupiedChange }: Props) {
  const { t } = useI18n();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [rovingId, setRovingId] = useState<string | null>(null);
  const tickRefs = useRef(new Map<string, HTMLButtonElement>());
  const pointerInsideRef = useRef(false);
  const focusInsideRef = useRef(false);
  const occupiedRef = useRef(false);

  const reportOccupied = useCallback(() => {
    const next = pointerInsideRef.current || focusInsideRef.current;
    if (next === occupiedRef.current) return;
    occupiedRef.current = next;
    onOccupiedChange?.(next);
  }, [onOccupiedChange]);

  if (!ready || narrow || items.length < USER_MESSAGE_MINIMAP_MIN_ITEMS) return null;

  const hoveredItem = items.find((item) => item.id === hoveredId) ?? null;
  const focusedItem = items.find((item) => item.id === focusedId) ?? null;
  const activeItem = items.find((item) => item.visibleIndex === activeVisibleIndex) ?? null;
  const rovingItem = items.find((item) => item.id === rovingId) ?? activeItem ?? items[0] ?? null;
  const previewItemId = (hoveredItem ?? focusedItem)?.id ?? null;

  const handleRailPointerEnter = () => {
    pointerInsideRef.current = true;
    reportOccupied();
  };

  const handleRailPointerLeave = () => {
    pointerInsideRef.current = false;
    setHoveredId(null);
    reportOccupied();
  };

  const handleRailFocus = () => {
    focusInsideRef.current = true;
    reportOccupied();
  };

  const handleRailBlur = (event: FocusEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    focusInsideRef.current = false;
    setFocusedId(null);
    reportOccupied();
  };

  const handleTickKeyDown = (event: KeyboardEvent<HTMLButtonElement>, item: UserMessageMinimapItem, index: number) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIndex = event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
      if (nextIndex === index) return;
      const nextItem = items[nextIndex];
      setHoveredId(null);
      setFocusedId(nextItem.id);
      setRovingId(nextItem.id);
      tickRefs.current.get(nextItem.id)?.focus();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(item);
    }
  };

  return (
    <nav
      className={styles.rail}
      aria-label={t("User message minimap")}
      data-user-message-minimap
      onPointerEnter={handleRailPointerEnter}
      onPointerLeave={handleRailPointerLeave}
      onFocus={handleRailFocus}
      onBlur={handleRailBlur}
    >
      <div className={styles.ticks} role="list">
        {items.map((item, index) => (
          <Tooltip
            key={item.id}
            content={<span className={styles.preview}>{formatUserMessageMinimapPreview(item.preview, t)}</span>}
            side="left"
            delayDuration={0}
            open={previewItemId === item.id}
            maxWidth={280}
          >
            <button
              type="button"
              role="listitem"
              aria-label={formatUserMessageMinimapPreview(item.preview, t)}
              className={styles.tick}
              data-minimap-item-id={item.id}
              data-visible-index={item.visibleIndex}
              data-state={item.visibleIndex === activeVisibleIndex ? "active" : "idle"}
              tabIndex={item.id === rovingItem?.id ? 0 : -1}
              ref={(element) => {
                if (element) tickRefs.current.set(item.id, element);
                else tickRefs.current.delete(item.id);
              }}
              onPointerEnter={() => setHoveredId(item.id)}
              onPointerLeave={() => setHoveredId((current) => (current === item.id ? null : current))}
              onFocus={() => {
                setFocusedId(item.id);
                setRovingId(item.id);
              }}
              onBlur={() => setFocusedId((current) => (current === item.id ? null : current))}
              onKeyDown={(event) => handleTickKeyDown(event, item, index)}
              onClick={() => onSelect(item)}
            />
          </Tooltip>
        ))}
      </div>
    </nav>
  );
}
