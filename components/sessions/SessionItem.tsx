"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import type { SessionInfo } from "@/lib/shared/types";
import { SESSION_ROW_HEIGHT_PX } from "@/lib/shared/sidebar-section";
import { sessionTimeLabel } from "@/lib/shared/session-time";
import { sessionDisplayTitle } from "@/lib/shared/session-title";
import { useI18n } from "@/hooks/useI18n";
import { useShellNarrowLayout } from "@/hooks/useShellNarrowLayout";
import type { SessionAttention } from "@/lib/shared/session-attention";
import { useToast } from "../ui/Toast";
import { Tooltip } from "../ui/Tooltip";
import { MarqueeText } from "../ui/MarqueeText";
import { isTouchCompatMouseEvent } from "@/lib/client/touch-compat";

export interface SessionMenuActions {
  rename: boolean;
  delete: boolean;
  renameSession?: (sessionId: string, name: string) => Promise<void>;
}

const DEFAULT_MENU_ACTIONS: SessionMenuActions = { rename: true, delete: true };

async function renameSessionOnServer(sessionId: string, name: string): Promise<void> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

interface SessionItemProps {
  session: SessionInfo;
  isSelected: boolean;
  openInTab?: boolean;
  onClick: () => void;
  onRenamed?: (sessionId: string, name: string) => void;
  onDeleted?: (id: string) => void;
  attention?: SessionAttention;
  actions?: SessionMenuActions;
}

export function SessionItem({
  session,
  isSelected,
  openInTab = false,
  onClick,
  onRenamed,
  onDeleted,
  attention,
  actions = DEFAULT_MENU_ACTIONS,
}: SessionItemProps) {
  const { t } = useI18n();
  const toast = useToast();
  const [hovered, setHovered] = useState(false);
  const [triggerHovered, setTriggerHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelMenuClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleMenuClose = useCallback(() => {
    cancelMenuClose();
    closeTimerRef.current = setTimeout(() => setMenuOpen(false), 140);
  }, [cancelMenuClose]);

  const openMenu = useCallback(() => {
    cancelMenuClose();
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setMenuPos({ top: rect.top, left: rect.right + 6 });
    setMenuOpen(true);
  }, [cancelMenuClose]);

  const openMenuAtPoint = useCallback(
    (x: number, y: number) => {
      cancelMenuClose();
      setMenuPos({ top: y, left: x });
      setMenuOpen(true);
    },
    [cancelMenuClose],
  );

  useEffect(() => {
    if (!menuOpen) {
      setMenuVisible(false);
      return;
    }
    const id = requestAnimationFrame(() => setMenuVisible(true));
    return () => cancelAnimationFrame(id);
  }, [menuOpen]);

  const handleMenuItem = useCallback(
    (fn?: () => void) => {
      cancelMenuClose();
      setMenuOpen(false);
      fn?.();
    },
    [cancelMenuClose],
  );

  useEffect(() => {
    if (!menuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (isTouchCompatMouseEvent()) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      cancelMenuClose();
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelMenuClose();
        setMenuOpen(false);
      }
    };
    const onScroll = () => {
      cancelMenuClose();
      setMenuOpen(false);
    };
    const onResize = () => {
      cancelMenuClose();
      setMenuOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen, cancelMenuClose]);

  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    },
    [],
  );

  const title = sessionDisplayTitle(session);

  const showActions = hovered || triggerHovered || menuOpen;
  const menuAvailable = actions.rename || actions.delete;
  const timeLabel = showActions ? sessionTimeLabel(session.modified, new Date()) : null;
  const timeText =
    timeLabel === null
      ? null
      : timeLabel.kind === "just-now"
        ? t("just now")
        : timeLabel.kind === "minutes"
          ? t("{n} minutes ago", { n: timeLabel.minutes })
          : timeLabel.kind === "hours"
            ? t("{n} hours ago", { n: timeLabel.hours })
            : timeLabel.kind === "date"
              ? timeLabel.text
              : timeLabel.days === 0
                ? t("Today")
                : timeLabel.days === 1
                  ? t("Yesterday")
                  : t("{n} days ago", { n: timeLabel.days });

  const beginRename = useCallback(() => {
    setRenameValue(session.name ?? "");
    setRenaming(true);
    setTimeout(() => inputRef.current?.select(), 0);
  }, [session.name]);

  const commitRename = useCallback(async () => {
    const name = renameValue.trim();
    setRenaming(false);
    if (name === (session.name ?? "")) return;
    try {
      await (actions.renameSession ?? renameSessionOnServer)(session.id, name);
      onRenamed?.(session.id, name);
      toast.show({ kind: "success", message: t("Session renamed") });
    } catch (e) {
      toast.show({
        kind: "error",
        message: e instanceof Error && e.message ? e.message : t("Failed to rename session"),
      });
    }
  }, [renameValue, session.id, session.name, onRenamed, actions.renameSession, t, toast]);

  const handleDeleteClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDelete(true);
  }, []);

  const handleDeleteConfirm = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      setConfirmDelete(false);
      setDeleting(true);
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(session.id)}`, { method: "DELETE" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        onDeleted?.(session.id);
        toast.show({ kind: "success", message: t("Session deleted") });
      } catch (err) {
        setDeleting(false);
        toast.show({
          kind: "error",
          message: err instanceof Error && err.message ? t("Failed to delete session") : String(err),
        });
      }
    },
    [session.id, onDeleted, t, toast],
  );

  const handleDeleteCancel = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDelete(false);
  }, []);

  const narrow = useShellNarrowLayout();
  const ITEM_HEIGHT = narrow ? "var(--hit-min)" : SESSION_ROW_HEIGHT_PX;

  const itemShadow = confirmDelete
    ? "none"
    : isSelected
      ? "var(--elevation-1)"
      : hovered
        ? "var(--elevation-1)"
        : "none";

  return (
    <div
      data-hit
      data-hit-surface
      onClick={confirmDelete || renaming ? undefined : onClick}
      onContextMenu={
        menuAvailable && narrow
          ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              openMenuAtPoint(event.clientX, event.clientY);
            }
          : undefined
      }
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
      }}
      style={{
        height: ITEM_HEIGHT,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        cursor: confirmDelete || renaming ? "default" : "pointer",
        background: confirmDelete
          ? "var(--error-bg)"
          : isSelected
            ? "var(--bg-selected)"
            : hovered
              ? "var(--bg-hover)"
              : "transparent",
        borderRadius: "var(--panel-radius)",
        boxShadow: itemShadow,
        transition: "background var(--dur-fast), box-shadow var(--dur-base)",
        opacity: deleting ? 0.5 : 1,
        overflow: "hidden",
      }}
    >
      {confirmDelete ? (
        <>
          <div
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12,
              color: "var(--text)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {t("Delete")}{" "}
            <span style={{ fontWeight: 600 }}>
              &ldquo;{title.slice(0, 22)}
              {title.length > 22 ? "…" : ""}&rdquo;
            </span>
            ?
          </div>
          <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
            <button
              data-hit
              onClick={handleDeleteConfirm}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                height: 28,
                padding: "0 10px",
                background: "var(--error)",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: "#fff",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6M14 11v6" />
                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
              {t("Delete")}
            </button>
            <button
              data-hit
              onClick={handleDeleteCancel}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: 28,
                padding: "0 10px",
                background: "var(--bg)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-sm)",
                color: "var(--text-muted)",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 500,
                whiteSpace: "nowrap",
              }}
            >
              {t("Cancel")}
            </button>
          </div>
        </>
      ) : renaming ? (
        <input
          ref={inputRef}
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            if (e.key === "Escape") setRenaming(false);
          }}
          autoFocus
          style={{
            flex: 1,
            fontSize: 12,
            padding: "4px 8px",
            border: "1px solid var(--accent)",
            borderRadius: "var(--radius-sm)",
            background: "var(--bg)",
            color: "var(--text)",
            height: 28,
          }}
        />
      ) : (
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            paddingLeft: 8,
            paddingRight: 8,
            gap: 6,
            overflow: "hidden",
          }}
        >
          <div
            style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6 }}
            aria-label={session.running ? `${title} (${t("running")})` : title}
          >
            {attention === "permission" && (
              <Tooltip content={t("Awaiting command approval")}>
                <span
                  aria-label={t("Awaiting command approval")}
                  className="permission-sidebar-pulse"
                  style={{
                    flexShrink: 0,
                    display: "inline-block",
                    width: 7,
                    height: 7,
                    borderRadius: "var(--radius-circle)",
                    background: "var(--error)",
                    boxShadow: "0 0 0 2px color-mix(in srgb, var(--error) 20%, transparent)",
                    animation: "ask-sidebar-pulse 1.6s ease-in-out infinite",
                  }}
                />
              </Tooltip>
            )}
            {attention === "question" && (
              <Tooltip content={t("Awaiting your answer")}>
                <span
                  aria-label={t("Awaiting your answer")}
                  style={{
                    flexShrink: 0,
                    display: "inline-block",
                    width: 7,
                    height: 7,
                    borderRadius: "var(--radius-circle)",
                    background: "var(--warning)",
                    boxShadow: "0 0 0 2px color-mix(in srgb, var(--warning) 20%, transparent)",
                    animation: "ask-sidebar-pulse 1.6s ease-in-out infinite",
                  }}
                />
              </Tooltip>
            )}
            <Tooltip content={title}>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 400,
                  lineHeight: 1.4,
                  minWidth: 0,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  color: session.running ? "var(--accent)" : "var(--text)",
                  animation: session.running ? "pi-running-title-breathe 2.8s ease-in-out infinite" : undefined,
                }}
              >
                <MarqueeText text={title} active={hovered && !confirmDelete && !renaming} />
              </div>
            </Tooltip>
            {openInTab && narrow && (
              <Tooltip content={t("Open in a tab")}>
                <span
                  data-session-open-tab={session.id}
                  aria-label={t("Open in a tab")}
                  style={{
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 14,
                    height: 14,
                    color: "var(--text-dim)",
                  }}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M3 8a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  </svg>
                </span>
              </Tooltip>
            )}
          </div>

          {showActions && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
              {timeText && (
                <span
                  style={{
                    fontSize: 11,
                    color: "var(--text-muted)",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {timeText}
                </span>
              )}
              {menuAvailable && (
                <button
                  ref={triggerRef}
                  data-hit
                  aria-label={t("More actions")}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (menuOpen) {
                      cancelMenuClose();
                      setMenuOpen(false);
                    } else {
                      openMenu();
                    }
                  }}
                  onMouseEnter={() => {
                    setTriggerHovered(true);
                    cancelMenuClose();
                  }}
                  onMouseLeave={() => {
                    setTriggerHovered(false);
                    if (menuOpen) scheduleMenuClose();
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 24,
                    height: 24,
                    padding: 0,
                    background: menuOpen ? "var(--bg-selected)" : "none",
                    border: menuOpen
                      ? "1px solid color-mix(in srgb, var(--accent) 35%, transparent)"
                      : "1px solid transparent",
                    borderRadius: "var(--radius-sm)",
                    color: menuOpen ? "var(--accent)" : "var(--text-muted)",
                    cursor: "pointer",
                    flexShrink: 0,
                    transition: "background var(--dur-base), color var(--dur-base), border-color var(--dur-base)",
                  }}
                  onMouseOver={(e) => {
                    if (menuOpen) return;
                    e.currentTarget.style.background = "var(--bg-hover)";
                    e.currentTarget.style.color = "var(--text)";
                  }}
                  onMouseOut={(e) => {
                    if (menuOpen) return;
                    e.currentTarget.style.background = "none";
                    e.currentTarget.style.color = "var(--text-muted)";
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    stroke="none"
                    style={{ opacity: menuOpen ? 1 : 0.85 }}
                  >
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {menuOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            onMouseEnter={cancelMenuClose}
            onMouseLeave={scheduleMenuClose}
            role="menu"
            style={{
              position: "fixed",
              top: menuPos.top,
              left: menuPos.left,
              zIndex: 9999,
              minWidth: 168,
              background: "var(--bg-panel)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-sm)",
              boxShadow: "var(--elevation-prominent)",
              padding: 4,
              display: "flex",
              flexDirection: "column",
              gap: 1,
              fontSize: 12,
              color: "var(--text)",
              transformOrigin: "left top",
              opacity: menuVisible ? 1 : 0,
              transform: menuVisible ? "translateY(0) scale(1)" : "translateY(-6px) scale(0.96)",
              transition:
                "opacity 140ms var(--ease-standard), transform var(--dur-base) cubic-bezier(0.22, 1, 0.36, 1)",
              pointerEvents: menuVisible ? "auto" : "none",
            }}
          >
            {actions.rename && (
              <MenuRow
                index={0}
                icon={<PencilIcon />}
                label={t("Rename")}
                onClick={() => handleMenuItem(beginRename)}
              />
            )}
            {actions.delete && (
              <MenuRow
                index={1}
                icon={<TrashIcon />}
                label={t("Delete")}
                destructive
                onClick={() =>
                  handleMenuItem(() => handleDeleteClick({ stopPropagation: () => {} } as React.MouseEvent))
                }
              />
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

function MenuRow({
  icon,
  label,
  destructive,
  onClick,
  index = 0,
}: {
  icon: React.ReactNode;
  label: string;
  destructive?: boolean;
  onClick: () => void;
  index?: number;
}) {
  const [hover, setHover] = useState(false);
  return (
    <div
      role="menuitem"
      data-hit
      tabIndex={-1}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 9px",
        borderRadius: "var(--radius-sm)",
        cursor: "pointer",
        userSelect: "none",
        color: destructive ? (hover ? "#fca5a5" : "var(--error)") : "var(--text)",
        background: hover ? (destructive ? "var(--error-bg)" : "var(--bg-hover)") : "transparent",
        animation: "pi-menu-row-in 220ms cubic-bezier(0.22, 1, 0.36, 1) both",
        animationDelay: `${40 + index * 28}ms`,
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 14,
          height: 14,
          color: destructive ? "var(--error)" : "var(--text-muted)",
          opacity: destructive ? 0.95 : 0.85,
        }}
      >
        {icon}
      </span>
      <span style={{ flex: 1 }}>{label}</span>
    </div>
  );
}

function PencilIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}
