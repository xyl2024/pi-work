"use client";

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
}

export function UserMessageMinimap({ items, ready, narrow, onSelect, activeVisibleIndex }: Props) {
  const { t } = useI18n();
  if (!ready || narrow || items.length < USER_MESSAGE_MINIMAP_MIN_ITEMS) return null;
  return (
    <nav className={styles.rail} aria-label={t("User message minimap")} data-user-message-minimap>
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
    </nav>
  );
}
