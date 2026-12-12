import type { ContextMenuItem } from "./context-menu-item";
import type { SessionExportFormat } from "./session-export";

export type SessionTabMenuTabKind = "session" | "draft" | "assistant";

export type SessionTabMenuBatchMode = "left" | "right" | "others";

export interface SessionTabMenuActions {
  onExport: (format: SessionExportFormat) => void;
  exportVisible: boolean;
  isExporting: boolean;
  onAutoName: () => void;
  autoNameVisible: boolean;
  canAutoName: boolean;
  isAutoNaming: boolean;
  onCompact: () => void;
  compactVisible: boolean;
  isCompacting: boolean;
  compactDisabled: boolean;
}

export interface SessionTabMenuTab {
  kind: SessionTabMenuTabKind;
  index: number;
  count: number;
  carriesSessionActions: boolean;
  onReload?: () => void;
  onClose: () => void;
  onBatchClose?: (mode: SessionTabMenuBatchMode) => void;
}

export interface SessionTabMenuInput {
  actions: SessionTabMenuActions;
  tab: SessionTabMenuTab;
  t: (key: string) => string;
}

function actionItems({ actions, t }: SessionTabMenuInput): ContextMenuItem[] {
  const items: ContextMenuItem[] = [];

  if (actions.exportVisible) {
    const exportItem = (format: SessionExportFormat, key: string, label: string): ContextMenuItem => ({
      key,
      label: t(label),
      onSelect: () => actions.onExport(format),
      disabled: actions.isExporting,
    });
    items.push(exportItem("html", "export-session", "Export session"));
    items.push(exportItem("jsonl", "export-jsonl", "Export JSONL"));
  }

  if (actions.autoNameVisible) {
    items.push({
      key: "auto-name",
      label: t("Auto-name session"),
      onSelect: actions.onAutoName,
      disabled: actions.isAutoNaming || !actions.canAutoName,
    });
  }

  if (actions.compactVisible) {
    items.push({
      key: "compact",
      label: t("Compact"),
      onSelect: actions.onCompact,
      disabled: actions.isCompacting || actions.compactDisabled,
    });
  }

  return items;
}

function tabItems({ tab, t }: SessionTabMenuInput, leadingSeparator: boolean): ContextMenuItem[] {
  const close = (mode: SessionTabMenuBatchMode) => () => tab.onBatchClose?.(mode);
  return [
    {
      key: "reload",
      label: t("Refresh"),
      onSelect: () => tab.onReload?.(),
      disabled: tab.kind !== "session" || !tab.onReload,
      separatorBefore: leadingSeparator,
    },
    { key: "close", label: t("Close tab"), onSelect: tab.onClose },
    {
      key: "close-left",
      label: t("Close tabs to the left"),
      onSelect: close("left"),
      disabled: tab.index === 0,
    },
    {
      key: "close-right",
      label: t("Close tabs to the right"),
      onSelect: close("right"),
      disabled: tab.index === tab.count - 1,
    },
    {
      key: "close-others",
      label: t("Close other tabs"),
      onSelect: close("others"),
      disabled: tab.count <= 1,
    },
  ];
}

export function sessionTabMenuItems(input: SessionTabMenuInput): ContextMenuItem[] {
  const actions = input.tab.carriesSessionActions ? actionItems(input) : [];
  return [...actions, ...tabItems(input, actions.length > 0)];
}
