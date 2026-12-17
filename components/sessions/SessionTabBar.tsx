"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { getSessionTabTitle, type SessionTab, type SessionTabStatus } from "@/hooks/sessionWorkspaceStore";
import { Tooltip } from "../ui/Tooltip";
import { MarqueeText } from "../ui/MarqueeText";
import { useContextMenu } from "../ui/ContextMenu";
import { useOptionalConfirm } from "../ui/ConfirmDialog";
import { InlineLoader } from "generative-loaders";
import { createEdgeAutoscroll } from "@/lib/client/tab-bar-autoscroll";
import { useChatHeaderActions } from "@/hooks/chatHeaderActionsStore";
import { sessionTabMenuItems, type SessionTabMenuActions } from "@/lib/shared/session-tab-menu";

const DRAG_END_SUPPRESS_MS = 500;

interface Props {
  tabs: SessionTab[];
  activeTabId: string | null;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewSession?: () => void;
  onBatchClose?: (tabId: string, mode: "left" | "right" | "others") => void;
  onReload?: (tabId: string) => void;
  onReorder?: (tabId: string, toIndex: number) => void;
  leadingControl?: ReactNode;
}

function statusLabel(status: SessionTabStatus, t: ReturnType<typeof useI18n>["t"]): string {
  if (status === "running") return t("running");
  if (status === "completed") return t("Background complete");
  if (status === "error") return t("Error");
  return "";
}

function StatusMark({ status }: { status: SessionTabStatus }) {
  if (status === "idle") return null;
  if (status === "running") {
    return (
      <span
        aria-hidden
        style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
      >
        <InlineLoader variant="orbit" size={14} color="var(--accent)" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      style={{
        width: 6,
        height: 6,
        borderRadius: "var(--radius-circle)",
        flexShrink: 0,
        background: status === "error" ? "var(--error)" : "var(--success)",
      }}
    />
  );
}

export function SessionTabBar({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewSession,
  onBatchClose,
  onReload,
  onReorder,
  leadingControl,
}: Props) {
  const { t } = useI18n();
  const cm = useContextMenu();
  const confirm = useOptionalConfirm();
  const headerActions = useChatHeaderActions();
  const dragTabIdRef = useRef<string | null>(null);
  const dropIndexRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragEndedAtRef = useRef(0);
  const closeArmedRef = useRef<string | null>(null);
  const [closeArmedId, setCloseArmedId] = useState<string | null>(null);
  const autoscrollRef = useRef<ReturnType<typeof createEdgeAutoscroll> | null>(null);
  const [indicatorX, setIndicatorX] = useState<number | null>(null);
  const [hoveredTabId, setHoveredTabId] = useState<string | null>(null);
  const getAutoscroll = useCallback(() => {
    if (!autoscrollRef.current) autoscrollRef.current = createEdgeAutoscroll();
    return autoscrollRef.current;
  }, []);
  const computeDropPoint = useCallback((clientX: number): { index: number; x: number | null } | null => {
    const draggedId = dragTabIdRef.current;
    if (!draggedId) return null;
    const container = scrollRef.current;
    if (!container) return null;
    const nodes = Array.from(container.querySelectorAll<HTMLElement>("[data-session-tab-id]")).filter(
      (node) => node.dataset.sessionTabId !== draggedId,
    );
    let index = 0;
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (clientX >= rect.left + rect.width / 2) index += 1;
    }
    const containerRect = container.getBoundingClientRect();
    let x: number | null = null;
    if (nodes.length > 0) {
      const anchorRect =
        index < nodes.length ? nodes[index].getBoundingClientRect() : nodes[nodes.length - 1].getBoundingClientRect();
      const anchor = index < nodes.length ? anchorRect.left : anchorRect.right;
      x = anchor - containerRect.left + container.scrollLeft;
    }
    return { index, x };
  }, []);
  const clearDropTarget = useCallback(() => {
    dropIndexRef.current = null;
    setIndicatorX(null);
  }, []);
  const resetDrag = useCallback(() => {
    dragTabIdRef.current = null;
    clearDropTarget();
    getAutoscroll().stop();
  }, [clearDropTarget, getAutoscroll]);
  const releaseCloseGuard = useCallback(() => {
    if (closeArmedRef.current === null) return;
    closeArmedRef.current = null;
    setCloseArmedId(null);
    window.removeEventListener("pointerup", releaseCloseGuard);
  }, []);
  const armCloseGuard = useCallback(
    (tabId: string) => {
      releaseCloseGuard();
      closeArmedRef.current = tabId;
      setCloseArmedId(tabId);
      window.addEventListener("pointerup", releaseCloseGuard);
    },
    [releaseCloseGuard],
  );
  useEffect(() => releaseCloseGuard, [releaseCloseGuard]);
  const isNoDropTarget = (event: { target: EventTarget | null }): boolean =>
    event.target instanceof Element && event.target.closest("[data-no-drop]") !== null;
  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth <= el.clientWidth) return;

    const lineHeight = 16;
    const page = Math.max(el.clientWidth, 200);
    const normalize = (raw: number) => {
      if (e.deltaMode === 1) return raw * lineHeight;
      if (e.deltaMode === 2) return raw * page;
      return raw;
    };
    const dx = normalize(e.deltaX);
    const dy = normalize(e.deltaY);
    const next = el.scrollLeft + dy + dx;
    if (next === el.scrollLeft) return;
    e.preventDefault();
    el.scrollLeft = next;
  }, []);

  const requestCompact = async () => {
    const ok = await confirm({
      title: t("Compact context?"),
      description: t(
        "This will summarize the conversation so far and clear older messages from the visible context. The compaction summary will be kept.",
      ),
      confirmLabel: t("Compact"),
      cancelLabel: t("Cancel"),
      destructive: false,
    });
    if (ok) headerActions?.onCompact();
  };

  const actions: SessionTabMenuActions = {
    onExport: (format) => headerActions?.onExport(format),
    exportVisible: headerActions?.exportVisible ?? false,
    isExporting: headerActions?.isExporting ?? false,
    onAutoName: () => headerActions?.onAutoName(),
    autoNameVisible: headerActions?.autoNameVisible ?? false,
    canAutoName: headerActions?.canAutoName ?? false,
    isAutoNaming: headerActions?.isAutoNaming ?? false,
    onCompact: requestCompact,
    compactVisible: headerActions?.compactVisible ?? false,
    isCompacting: headerActions?.isCompacting ?? false,
    compactDisabled: headerActions?.compactDisabled ?? false,
  };

  const menuItemsFor = (tab: SessionTab) =>
    sessionTabMenuItems({
      actions,
      tab: {
        kind: tab.kind,
        index: tabs.findIndex((item) => item.tabId === tab.tabId),
        count: tabs.length,
        carriesSessionActions: tab.tabId === activeTabId && tab.kind === "session",
        onReload: onReload ? () => onReload(tab.tabId) : undefined,
        onClose: () => onCloseTab(tab.tabId),
        onBatchClose: onBatchClose ? (mode) => onBatchClose(tab.tabId, mode) : undefined,
      },
      t,
    });

  const activeTab = tabs.find((tab) => tab.tabId === activeTabId) ?? null;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        minWidth: 0,
        height: 34,
        flexShrink: 0,
        background: "transparent",
        borderRadius: "var(--panel-radius) var(--panel-radius) 0 0",
        overflow: "hidden",
        padding: "0 6px",
        gap: 2,
      }}
    >
      {leadingControl && <div style={{ flexShrink: 0, display: "flex", alignItems: "stretch" }}>{leadingControl}</div>}
      <div
        ref={scrollRef}
        onWheel={handleWheel}
        data-hide-v-scrollbar
        onDragOver={(event) => {
          if (!dragTabIdRef.current) return;
          if (isNoDropTarget(event)) {
            clearDropTarget();
            return;
          }
          event.preventDefault();
          const point = computeDropPoint(event.clientX);
          if (!point) return;
          dropIndexRef.current = point.index;
          setIndicatorX(point.x);
          getAutoscroll().update(event.clientX);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const draggedId = dragTabIdRef.current;
          const dropIndex = dropIndexRef.current ?? computeDropPoint(event.clientX)?.index ?? null;
          resetDrag();
          if (draggedId && dropIndex !== null && !isNoDropTarget(event)) onReorder?.(draggedId, dropIndex);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            clearDropTarget();
            getAutoscroll().outside();
          }
        }}
        style={{
          display: "flex",
          alignItems: "center",
          flex: 1,
          minWidth: 0,
          background: "transparent",
          overflowX: "auto",
          height: 34,
          gap: 2,
          position: "relative",
        }}
      >
        {indicatorX !== null && dragTabIdRef.current !== null && (
          <div
            aria-hidden
            style={{
              position: "absolute",
              top: 2,
              bottom: 2,
              left: 0,
              width: 2,
              borderRadius: "var(--radius-pill)",
              background: "var(--accent)",
              transform: `translateX(${indicatorX - 1}px)`,
              pointerEvents: "none",
            }}
          />
        )}
        {tabs.map((tab) => {
          const active = tab.tabId === activeTabId;
          const title =
            tab.kind === "assistant"
              ? t("Assistant")
              : tab.kind === "draft"
                ? t("New session")
                : getSessionTabTitle(tab.session!);
          const tooltip =
            tab.kind === "draft" ? (tab.cwd ? `${t("New session")} · ${tab.cwd}` : t("New session")) : title;
          const stateText = statusLabel(tab.status, t);
          return (
            <div
              key={tab.tabId}
              className="group/tab"
              data-session-tab-id={tab.tabId}
              draggable={closeArmedId !== tab.tabId}
              onDragStart={(event) => {
                if (event.target instanceof Element && event.target.closest("[data-no-drag]")) {
                  event.preventDefault();
                  return;
                }
                dragTabIdRef.current = tab.tabId;
                clearDropTarget();
                const scroller = scrollRef.current;
                if (scroller) getAutoscroll().start(scroller);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", tab.tabId);
              }}
              onDragEnd={() => {
                dragEndedAtRef.current = Date.now();
                resetDrag();
              }}
              onMouseEnter={() => setHoveredTabId(tab.tabId)}
              onMouseLeave={() => setHoveredTabId((current) => (current === tab.tabId ? null : current))}
              onClick={() => {
                if (Date.now() - dragEndedAtRef.current < DRAG_END_SUPPRESS_MS) return;
                onSelectTab(tab.tabId);
              }}
              onDoubleClick={(event) => {
                if (Date.now() - dragEndedAtRef.current < DRAG_END_SUPPRESS_MS) return;
                event.stopPropagation();
                onCloseTab(tab.tabId);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                cm.open({
                  x: event.clientX,
                  y: event.clientY,
                  items: menuItemsFor(tab),
                  triggerElement: event.currentTarget as HTMLElement,
                });
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                height: 24,
                padding: "0 4px 0 8px",
                background: active ? "var(--bg-selected)" : "transparent",
                cursor: "pointer",
                fontSize: 12,
                color: active ? "var(--text)" : "var(--text-muted)",
                whiteSpace: "nowrap",
                maxWidth: 200,
                flexShrink: 0,
                userSelect: "none",
                transition: "background var(--dur-fast), color var(--dur-fast)",
                borderRadius: "var(--panel-radius)",
              }}
            >
              <StatusMark status={tab.status} />
              {tab.dirty && (
                <Tooltip content={t("Unsaved draft")}>
                  <span
                    aria-label={t("Unsaved draft")}
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "var(--radius-circle)",
                      background: "var(--warning)",
                      flexShrink: 0,
                    }}
                  />
                </Tooltip>
              )}
              <Tooltip content={stateText ? `${tooltip} · ${stateText}` : tooltip}>
                <span
                  style={{
                    minWidth: 0,
                    flex: 1,
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                    fontWeight: active ? 500 : 400,
                  }}
                >
                  <MarqueeText text={title} active={hoveredTabId === tab.tabId} />
                </span>
              </Tooltip>
              <Tooltip content={t("Close tab")}>
                <button
                  type="button"
                  aria-label={`${t("Close tab")} ${title}`}
                  draggable={false}
                  data-no-drag
                  onMouseDown={(event) => {
                    if (event.button !== 0) return;
                    armCloseGuard(tab.tabId);
                  }}
                  onClick={(event) => {
                    event.stopPropagation();
                    onCloseTab(tab.tabId);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 16,
                    height: 16,
                    padding: 0,
                    flexShrink: 0,
                    border: "none",
                    background: "transparent",
                    borderRadius: "var(--radius-xs)",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                >
                  ×
                </button>
              </Tooltip>
            </div>
          );
        })}
        {onNewSession && (
          <Tooltip content={t("New session")}>
            <button
              type="button"
              aria-label={t("New session")}
              onClick={onNewSession}
              data-no-drag
              data-no-drop
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 24,
                height: 24,
                flexShrink: 0,
                padding: 0,
                border: "none",
                background: "transparent",
                borderRadius: "var(--radius-xs)",
                color: "var(--text-muted)",
                cursor: "pointer",
                fontSize: 16,
                lineHeight: 1,
              }}
            >
              +
            </button>
          </Tooltip>
        )}
      </div>
      {activeTab?.kind === "session" && (
        <Tooltip content={t("Session actions")}>
          <button
            type="button"
            aria-label={t("Session actions")}
            aria-haspopup="menu"
            data-no-drag
            data-no-drop
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              cm.open({
                x: rect.left,
                y: rect.bottom,
                items: menuItemsFor(activeTab),
                triggerElement: event.currentTarget,
              });
            }}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 24,
              height: 24,
              flexShrink: 0,
              padding: 0,
              border: "none",
              background: "transparent",
              borderRadius: "var(--radius-xs)",
              color: "var(--text-muted)",
              cursor: "pointer",
              fontSize: 14,
              lineHeight: 1,
            }}
          >
            ⋯
          </button>
        </Tooltip>
      )}
    </div>
  );
}
