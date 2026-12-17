"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import { ProviderGearIcon, ProviderIcon, resolveProviderIcon } from "@/components/ui/ProviderIcon";
import { UNKNOWN_MODEL_VALUE, modelTableRow, type ModelTableModel } from "@/lib/shared/models-config-table";
import styles from "./ModelTable.module.css";

export interface ModelTableItem {
  key: string;
  provider?: string;
  model: ModelTableModel;
  onOpen?: () => void;
  onEdit?: () => void;
  onTest?: () => void;
  onRemove?: () => void;
  onSetDefault?: () => void;
  isDefault?: boolean;
  badge?: string;
}

function unknownClass(value: string): string {
  return value === UNKNOWN_MODEL_VALUE ? ` ${styles.unknown}` : "";
}

export function ModelTableRow({
  provider,
  model,
  modelIcons,
  onOpen,
  onEdit,
  onTest,
  onRemove,
  onSetDefault,
  isDefault = false,
  badge,
  active = false,
  onHover,
  rowRef,
}: {
  provider?: string;
  model: ModelTableModel;
  modelIcons?: Record<string, string>;
  onOpen?: () => void;
  onEdit?: () => void;
  onTest?: () => void;
  onRemove?: () => void;
  onSetDefault?: () => void;
  isDefault?: boolean;
  badge?: string;
  active?: boolean;
  onHover?: () => void;
  rowRef?: (element: HTMLTableRowElement | null) => void;
}) {
  const { t } = useI18n();
  const row = modelTableRow(model);
  const iconId = resolveProviderIcon(provider, model.id, modelIcons);

  return (
    <tr
      ref={rowRef}
      className={styles.row}
      data-active={active ? "true" : undefined}
      data-clickable={onOpen ? "true" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onMouseEnter={onHover}
      onClick={onOpen}
      onKeyDown={(event: KeyboardEvent<HTMLTableRowElement>) => {
        if (!onOpen || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onOpen();
      }}
    >
      <td className={styles.cell}>
        <span className={styles.titleRow}>
          <span className={styles.modelIcon} aria-hidden="true">
            <ProviderIcon id={iconId ?? ""} size={14} fallback={<ProviderGearIcon size={13} />} />
          </span>
          <span className={styles.name}>{row.title || t("new model")}</span>
          {badge && <span className={styles.badge}>{t(badge)}</span>}
        </span>
        {row.subtitle && <span className={styles.id}>{row.subtitle}</span>}
      </td>
      <td className={styles.cell}>
        {row.capabilities.length > 0 && (
          <span className={styles.tags}>
            {row.capabilities.map((capability) => (
              <span key={capability} className={styles.tag}>
                {t(capability)}
              </span>
            ))}
          </span>
        )}
      </td>
      <td className={`${styles.cell} ${styles.numeric}${unknownClass(row.context)}`}>{row.context}</td>
      <td className={`${styles.cell} ${styles.numeric}${unknownClass(row.price)}`}>{row.price}</td>
      <td className={`${styles.cell} ${styles.actionCell}`}>
        {onEdit && (
          <Tooltip content={t("Edit")}>
            <button
              type="button"
              className={styles.editButton}
              aria-label={t("Edit")}
              onClick={(event) => {
                event.stopPropagation();
                onEdit();
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
          </Tooltip>
        )}
        {onSetDefault &&
          (isDefault ? (
            <Tooltip content={t("Default model")}>
              <span className={`${styles.defaultMark}`} role="img" aria-label={t("Default model")}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8L12 3z" />
                </svg>
              </span>
            </Tooltip>
          ) : (
            <Tooltip content={t("Set as default")}>
              <button
                type="button"
                className={styles.defaultButton}
                aria-label={t("Set as default")}
                onClick={(event) => {
                  event.stopPropagation();
                  onSetDefault();
                }}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1L3.2 9.4l6.1-.8L12 3z" />
                </svg>
              </button>
            </Tooltip>
          ))}
        {onTest && (
          <Tooltip content={t("Test connection")}>
            <button
              type="button"
              className={styles.testButton}
              aria-label={t("Test connection")}
              onClick={(event) => {
                event.stopPropagation();
                onTest();
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" />
              </svg>
            </button>
          </Tooltip>
        )}
        {onRemove && (
          <Tooltip content={t("Delete")}>
            <button
              type="button"
              className={styles.removeButton}
              aria-label={t("Delete")}
              onClick={(event) => {
                event.stopPropagation();
                onRemove();
              }}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 6h18" />
                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                <path d="M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6" />
              </svg>
            </button>
          </Tooltip>
        )}
      </td>
    </tr>
  );
}

export function ModelTable({
  items,
  onSelect,
  label,
  modelIcons,
  activeKey = null,
  onHoverItem,
}: {
  items: readonly ModelTableItem[];
  onSelect?: (item: ModelTableItem) => void;
  label?: string;
  modelIcons?: Record<string, string>;
  activeKey?: string | null;
  onHoverItem?: (item: ModelTableItem) => void;
}) {
  const { t } = useI18n();
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  useEffect(() => {
    if (activeKey) rowRefs.current.get(activeKey)?.scrollIntoView({ block: "nearest" });
  }, [activeKey]);

  return (
    <div className={styles.scroll}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            <th scope="col" className={styles.headCell}>
              {t("Model")}
            </th>
            <th scope="col" className={styles.headCell}>
              {t("Features")}
            </th>
            <th scope="col" className={`${styles.headCell} ${styles.numeric}`}>
              {t("Context")}
            </th>
            <th scope="col" className={`${styles.headCell} ${styles.numeric}`}>
              {t("Input / Output")}
              <span className={styles.unit}>$/M</span>
            </th>
            <th scope="col" className={`${styles.headCell} ${styles.actionHead}`}>
              {t("Actions")}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ModelTableRow
              key={item.key}
              provider={item.provider}
              model={item.model}
              modelIcons={modelIcons}
              badge={item.badge}
              active={item.key === activeKey}
              rowRef={(element) => {
                if (element) rowRefs.current.set(item.key, element);
                else rowRefs.current.delete(item.key);
              }}
              onHover={onHoverItem ? () => onHoverItem(item) : undefined}
              onEdit={item.onEdit}
              onTest={item.onTest}
              onRemove={item.onRemove}
              onSetDefault={item.onSetDefault}
              isDefault={item.isDefault}
              onOpen={item.onOpen ?? (onSelect ? () => onSelect(item) : undefined)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
