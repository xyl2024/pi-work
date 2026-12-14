"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "../ui/Tooltip";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/client/clipboard";
import { ICONS } from "@/components/ui/icons";
import { useContextMenu, type ContextMenuItem } from "../ui/ContextMenu";
import { useShellNarrowLayout } from "@/hooks/useShellNarrowLayout";
import { hasLivePane, panesInPhase, prunePanes, type TerminalPanePhase } from "@/lib/shared/terminal-panes";

const CWD_KEY = "pi-terminal-cwd";
const STATE_KEY = "pi-terminal-tabs-state";

function newSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function terminalSizeButtonStyle(active: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 24,
    height: 24,
    padding: 0,
    background: active ? "var(--bg-selected)" : "transparent",
    border: "none",
    borderRadius: "var(--radius-xs)",
    color: active ? "var(--accent)" : "var(--text-muted)",
    cursor: "pointer",
    flexShrink: 0,
  };
}

export interface TerminalPanelProps {
  defaultCwd: string;
  open: boolean;
  onClosePanel: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
}

interface TabInfo {
  id: number;
  cwd: string;
  title?: string;
  panes: string[];
  sessionIds: Record<string, string>;
}

interface PersistedTerminalState {
  tabs: TabInfo[];
  activeId: number | null;
  nextId: number;
  splitRatio: Record<number, number>;
  focusedPane: Record<number, string>;
}

function loadPersistedState(): PersistedTerminalState | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTerminalState;
    if (!Array.isArray(parsed.tabs) || typeof parsed.nextId !== "number") return null;
    const tabs = parsed.tabs.filter(
      (tab) =>
        tab &&
        typeof tab.id === "number" &&
        typeof tab.cwd === "string" &&
        Array.isArray(tab.panes) &&
        tab.panes.length > 0,
    );
    for (const tab of tabs) {
      tab.sessionIds = { ...tab.sessionIds };
      for (const pane of tab.panes) {
        if (!tab.sessionIds[pane]) tab.sessionIds[pane] = newSessionId();
      }
    }
    return { ...parsed, tabs, activeId: typeof parsed.activeId === "number" ? parsed.activeId : null };
  } catch {
    return null;
  }
}

const MIN_PANE_WIDTH = 120;

function terminalBasename(cwd: string): string {
  const normalized = cwd.replace(/[\\/]+$/, "");
  return normalized.split(/[\\/]/).pop() || cwd;
}

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    background: v("--surface-workspace", "#0d1117"),
    foreground: v("--text", "#e6edf3"),
    cursor: v("--accent", "#4f9cf9"),
    selectionBackground: v("--bg-selected", "#264f78"),
    fontFamily: v("--font-mono-stack", "monospace"),
  };
}

const smallButtonStyle: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-xs)",
  color: "var(--text)",
  padding: "2px 10px",
  cursor: "pointer",
  fontSize: 12,
  flexShrink: 0,
};

function TerminalInstance({
  cwd,
  active,
  focused = false,
  sessionId,
  paneKey,
  killRegistry,
  onPhaseChange,
}: {
  cwd: string;
  active: boolean;
  focused?: boolean;
  sessionId: string;
  paneKey: string;
  killRegistry: React.MutableRefObject<Map<string, () => void>>;
  onPhaseChange: (paneKey: string, phase: TerminalPanePhase | null) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const focusedRef = useRef(focused);
  useEffect(() => {
    focusedRef.current = focused;
  }, [focused]);
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Exclude<TerminalPanePhase, "closed">>("connecting");
  const [statusMsg, setStatusMsg] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const onPhaseChangeRef = useRef(onPhaseChange);

  useEffect(() => {
    onPhaseChangeRef.current = onPhaseChange;
  }, [onPhaseChange]);

  useEffect(() => {
    onPhaseChangeRef.current(paneKey, phase);
  }, [paneKey, phase]);

  useEffect(() => {
    const report = onPhaseChangeRef.current;
    return () => report(paneKey, null);
  }, [paneKey]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/terminal")
      .then(async (res) => {
        if (!res.ok) throw new Error(tRef.current("Terminal server unavailable"));
        const { port, token } = (await res.json()) as { port: number; token: string };
        if (cancelled) return;
        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
        setWsUrl(`${proto}//${window.location.hostname}:${port}/?token=${token}`);
      })
      .catch((err) => {
        if (cancelled) return;
        setStatusMsg(err instanceof Error ? err.message : tRef.current("Terminal connection failed"));
        setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [retryKey]);

  useEffect(() => {
    if (!wsUrl) return;
    const container = containerRef.current;
    if (!container) return;

    const theme = readTheme();
    const term = new Terminal({
      fontFamily: theme.fontFamily,
      fontSize: 13,
      cursorBlink: true,
      theme: {
        background: theme.background,
        foreground: theme.foreground,
        cursor: theme.cursor,
        selectionBackground: theme.selectionBackground,
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);

    const webLinks = new WebLinksAddon((event, uri) => {
      if (event.ctrlKey || event.metaKey) {
        window.open(uri, "_blank", "noopener");
      }
    });
    term.loadAddon(webLinks);
    term.open(container);
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !event.ctrlKey || !event.shiftKey || event.code !== "KeyC") {
        return true;
      }
      event.preventDefault();
      if (!term.hasSelection()) return false;
      void copyText(term.getSelection()).then(
        () => term.clearSelection(),
        (err: unknown) => {
          console.error("terminal clipboard write failed", err);
          toast.show({ kind: "error", message: tRef.current("Clipboard access denied") });
        },
      );
      return false;
    });
    if (focusedRef.current) term.focus();
    try {
      fit.fit();
    } catch {}
    termRef.current = term;
    fitRef.current = fit;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    const registry = killRegistry.current;

    let settled = false;
    let wasReady = false;

    const reportLost = (): boolean => {
      if (!wasReady) return false;
      wasReady = false;
      onPhaseChangeRef.current(paneKey, "closed");
      return true;
    };

    ws.onopen = () => {
      if (settled) return;
      wasReady = true;
      ws.send(JSON.stringify({ type: "start", cwd, sessionId }));
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      setPhase("ready");
    };
    registry.set(paneKey, () => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "kill", sessionId }));
    });

    ws.onmessage = (ev) => {
      let msg: { type?: string; data?: string; code?: number; message?: string };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.type === "data" && typeof msg.data === "string") {
        term.write(msg.data);
      } else if (msg.type === "error") {
        setStatusMsg(msg.message ?? tRef.current("Terminal error"));
        setPhase("error");
      } else if (msg.type === "exit") {
        reportLost();
      }
    };
    ws.onerror = () => {
      if (settled || reportLost()) return;
      setStatusMsg(tRef.current("Terminal connection failed"));
      setPhase("error");
    };
    ws.onclose = () => {
      if (settled || reportLost()) return;
      setStatusMsg(tRef.current("Terminal connection closed"));
      setPhase("error");
    };

    const dataSub = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "data", data }));
    });
    const resizeSub = term.onResize(({ cols, rows }) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "resize", cols, rows }));
      }
    });

    const sendClipboardText = (text: string) => {
      if (!text) return;
      const liveWs = wsRef.current;
      if (liveWs?.readyState === WebSocket.OPEN) {
        liveWs.send(JSON.stringify({ type: "data", data: text }));
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      if (term.hasSelection()) {
        const selection = term.getSelection();
        void copyText(selection).then(
          () => {
            term.clearSelection();
          },
          (err: unknown) => {
            console.error("terminal clipboard write failed", err);
            toast.show({ kind: "error", message: tRef.current("Clipboard access denied") });
          },
        );
        return;
      }

      if (!navigator.clipboard?.readText) {
        toast.show({ kind: "error", message: tRef.current("Use Ctrl + Shift + V to paste") });
        return;
      }
      navigator.clipboard.readText().then(sendClipboardText, (err: unknown) => {
        console.error("terminal clipboard read failed", err);
        toast.show({ kind: "error", message: tRef.current("Use Ctrl + Shift + V to paste") });
      });
    };
    const handlePaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text/plain");
      if (text === undefined) return;
      e.preventDefault();
      sendClipboardText(text);
    };
    term.element?.addEventListener("contextmenu", handleContextMenu);
    term.element?.addEventListener("paste", handlePaste);

    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {}
    });
    ro.observe(container);

    return () => {
      settled = true;
      registry.delete(paneKey);
      dataSub.dispose();
      resizeSub.dispose();
      term.element?.removeEventListener("contextmenu", handleContextMenu);
      term.element?.removeEventListener("paste", handlePaste);
      ro.disconnect();
      try {
        ws.close();
      } catch {}
      wsRef.current = null;
      termRef.current = null;
      fitRef.current = null;
      term.dispose();
    };
  }, [wsUrl, cwd, toast, sessionId, paneKey, killRegistry]);

  useEffect(() => {
    if (!active) return;
    try {
      fitRef.current?.fit();
    } catch {}
  }, [active]);

  useEffect(() => {
    if (!active || !focused) return;
    termRef.current?.focus();
  }, [active, focused]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div ref={containerRef} data-long-press-native style={{ flex: 1, minHeight: 0, padding: 4 }} />
      {phase !== "ready" && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexShrink: 0,
            padding: "4px 10px",
            borderTop: "1px solid var(--border)",
            background: "var(--bg-panel)",
            fontSize: 12,
            color: "var(--text-muted)",
          }}
        >
          {phase === "connecting" && <span>{t("Connecting")}…</span>}
          {phase === "error" && (
            <>
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {statusMsg}
              </span>
              <button style={smallButtonStyle} onClick={() => setRetryKey((k) => k + 1)}>
                {t("Retry")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function TerminalPanel({ defaultCwd, open, onClosePanel, fullscreen, onToggleFullscreen }: TerminalPanelProps) {
  const { t } = useI18n();
  const cm = useContextMenu();
  const narrow = useShellNarrowLayout();
  const initialRef = useRef<PersistedTerminalState | null | undefined>(undefined);
  if (initialRef.current === undefined) initialRef.current = loadPersistedState();
  const initial = initialRef.current;
  const [tabs, setTabs] = useState<TabInfo[]>(() => initial?.tabs ?? []);
  const [activeId, setActiveId] = useState<number | null>(() => initial?.activeId ?? null);
  const nextIdRef = useRef(initial?.nextId ?? 1);
  const killRegistryRef = useRef<Map<string, () => void>>(new Map());
  const [splitRatio, setSplitRatio] = useState<Record<number, number>>(() => initial?.splitRatio ?? {});
  const [focusedPane, setFocusedPane] = useState<Record<number, string>>(() => initial?.focusedPane ?? {});
  const [panePhases, setPanePhases] = useState<Record<string, TerminalPanePhase>>({});
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const panePhasesRef = useRef(panePhases);
  panePhasesRef.current = panePhases;

  useEffect(() => {
    try {
      const state: PersistedTerminalState = {
        tabs,
        activeId,
        nextId: nextIdRef.current,
        splitRatio,
        focusedPane,
      };
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch {}
  }, [tabs, activeId, splitRatio, focusedPane]);

  const createTerminal = useCallback((cwd: string) => {
    const id = nextIdRef.current++;
    const paneKey = `${id}`;
    try {
      localStorage.setItem(CWD_KEY, cwd);
    } catch {}
    setTabs((prev) => [
      ...prev,
      { id, cwd, title: terminalBasename(cwd), panes: [paneKey], sessionIds: { [paneKey]: newSessionId() } },
    ]);
    setActiveId(id);
  }, []);

  const reportPanePhase = useCallback((paneKey: string, phase: TerminalPanePhase | null) => {
    setPanePhases((prev) => {
      if (phase === null) {
        if (!(paneKey in prev)) return prev;
        const next = { ...prev };
        delete next[paneKey];
        return next;
      }
      if (prev[paneKey] === phase) return prev;
      return { ...prev, [paneKey]: phase };
    });
  }, []);

  useEffect(() => {
    const closed = panesInPhase(tabs, panePhases, "closed");
    if (closed.size === 0) return;
    setPanePhases((prev) => {
      const next = { ...prev };
      for (const pane of closed) delete next[pane];
      return next;
    });
    setTabs((prev) => prunePanes(prev, closed));
  }, [tabs, panePhases]);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open || wasOpen) return;
    const failed = panesInPhase(tabsRef.current, panePhasesRef.current, "error");
    const remaining = prunePanes(tabsRef.current, failed);
    if (remaining !== tabsRef.current) setTabs(remaining);
    if (hasLivePane(remaining, panePhasesRef.current)) return;
    createTerminal(defaultCwd || "~");
  }, [open, defaultCwd, createTerminal]);

  const closeTerminal = useCallback((id: number) => {
    setTabs((prev) => {
      const tab = prev.find((t) => t.id === id);
      if (tab) for (const pane of tab.panes) killRegistryRef.current.get(pane)?.();
      return prev.filter((tab) => tab.id !== id);
    });
  }, []);

  const closeTabsExcept = useCallback((keepIds: Set<number>) => {
    setTabs((prev) => {
      for (const tab of prev) {
        if (keepIds.has(tab.id)) continue;
        for (const pane of tab.panes) killRegistryRef.current.get(pane)?.();
      }
      return prev.filter((tab) => keepIds.has(tab.id));
    });
  }, []);

  const splitTerminal = useCallback((tabId: number) => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId || tab.panes.length !== 1) return tab;
        const paneKey = `${tabId}-b`;
        return { ...tab, panes: [tab.panes[0], paneKey], sessionIds: { ...tab.sessionIds, [paneKey]: newSessionId() } };
      }),
    );
    setSplitRatio((prev) => {
      if (prev[tabId] === undefined) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    setFocusedPane((prev) => ({ ...prev, [tabId]: `${tabId}-b` }));
  }, []);

  const closePane = useCallback((tabId: number, paneKey: string) => {
    killRegistryRef.current.get(paneKey)?.();
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId || tab.panes.length !== 2) return tab;
        const sessionIds = { ...tab.sessionIds };
        delete sessionIds[paneKey];
        return { ...tab, panes: tab.panes.filter((key) => key !== paneKey), sessionIds };
      }),
    );
    setSplitRatio((prev) => {
      if (prev[tabId] === undefined) return prev;
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }, []);

  const startSplitDrag = useCallback((tabId: number, startRatio: number, e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const wrapper = e.currentTarget.parentElement;
    if (!wrapper) return;
    const width = wrapper.getBoundingClientRect().width;
    if (width < MIN_PANE_WIDTH * 2) return;
    const startX = e.clientX;
    const min = MIN_PANE_WIDTH / width;
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(1 - min, Math.max(min, startRatio + (ev.clientX - startX) / width));
      setSplitRatio((prev) => ({ ...prev, [tabId]: next }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
  }, []);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");

  const startRename = useCallback((tab: TabInfo) => {
    setEditingId(tab.id);
    setEditingValue(tab.title ?? tab.cwd);
  }, []);

  const commitRename = useCallback(() => {
    if (editingId === null) return;
    const next = editingValue.trim();
    setTabs((prev) => prev.map((tab) => (tab.id === editingId ? { ...tab, title: next || undefined } : tab)));
    setEditingId(null);
    setEditingValue("");
  }, [editingId, editingValue]);

  const cancelRename = useCallback(() => {
    setEditingId(null);
    setEditingValue("");
  }, []);

  useEffect(() => {
    if (tabs.length === 0) {
      if (activeId !== null) setActiveId(null);
      return;
    }
    if (!tabs.some((tab) => tab.id === activeId)) {
      setActiveId(tabs[tabs.length - 1].id);
    }
  }, [tabs, activeId]);

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const handleTabWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const lineHeight = 16;
    const page = Math.max(el.clientWidth, 200);
    const normalize = (value: number) => {
      if (e.deltaMode === 1) return value * lineHeight;
      if (e.deltaMode === 2) return value * page;
      return value;
    };
    const next = el.scrollLeft + normalize(e.deltaY) + normalize(e.deltaX);
    if (next === el.scrollLeft) return;
    e.preventDefault();
    el.scrollLeft = next;
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--surface-workspace)" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          flexShrink: 0,
          height: 34,
          background: "transparent",
          borderBottom: "1px solid var(--border)",
          padding: "0 6px",
          gap: 2,
          minWidth: 0,
        }}
      >
        <div
          ref={tabScrollRef}
          onWheel={handleTabWheel}
          style={{
            display: "flex",
            alignItems: "center",
            flex: 1,
            minWidth: 0,
            overflowX: "auto",
            overflowY: "hidden",
            gap: 2,
          }}
        >
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <Tooltip key={tab.id} content={tab.cwd}>
                <div
                  onClick={() => setActiveId(tab.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const index = tabs.findIndex((item) => item.id === tab.id);
                    const splitItems: ContextMenuItem[] =
                      tab.panes.length === 1
                        ? [
                            {
                              key: "split",
                              label: t("Split tab"),
                              onSelect: () => splitTerminal(tab.id),
                            },
                          ]
                        : [
                            {
                              key: "unsplit",
                              label: t("Unsplit tab"),
                              onSelect: () => closePane(tab.id, tab.panes[1]),
                            },
                          ];
                    const closeItems: ContextMenuItem[] = [
                      { key: "close", label: t("Close tab"), onSelect: () => closeTerminal(tab.id) },
                      {
                        key: "close-left",
                        label: t("Close tabs to the left"),
                        disabled: index <= 0,
                        onSelect: () => closeTabsExcept(new Set(tabs.slice(index).map((item) => item.id))),
                      },
                      {
                        key: "close-right",
                        label: t("Close tabs to the right"),
                        disabled: index >= tabs.length - 1,
                        onSelect: () => closeTabsExcept(new Set(tabs.slice(0, index + 1).map((item) => item.id))),
                      },
                      {
                        key: "close-others",
                        label: t("Close other tabs"),
                        disabled: tabs.length <= 1,
                        onSelect: () => closeTabsExcept(new Set([tab.id])),
                      },
                    ];
                    const items: ContextMenuItem[] = [
                      ...splitItems,
                      ...closeItems.map((item, itemIndex) =>
                        itemIndex === 0 ? { ...item, separatorBefore: true } : item,
                      ),
                    ];
                    cm.open({ x: e.clientX, y: e.clientY, items, triggerElement: e.currentTarget as HTMLElement });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startRename(tab);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    flexShrink: 0,
                    maxWidth: 200,
                    height: 24,
                    padding: "0 4px 0 8px",
                    borderRadius: "var(--radius-xs)",
                    cursor: "pointer",
                    background: active ? "var(--bg-selected)" : "transparent",
                    color: active ? "var(--text)" : "var(--text-muted)",
                    fontSize: 12,
                  }}
                >
                  <TerminalTabIcon />
                  {editingId === tab.id ? (
                    <input
                      autoFocus
                      value={editingValue}
                      onChange={(e) => setEditingValue(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitRename();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          cancelRename();
                        }
                        e.stopPropagation();
                      }}
                      onBlur={commitRename}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        width: "100%",
                        background: "var(--bg)",
                        color: "var(--text)",
                        border: "1px solid var(--accent)",
                        borderRadius: "var(--radius-xs)",
                        padding: "0 4px",
                        height: 18,
                        fontSize: 12,
                        fontFamily: "var(--font-sans)",
                      }}
                    />
                  ) : (
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {tab.title || terminalBasename(tab.cwd)}
                    </span>
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTerminal(tab.id);
                    }}
                    aria-label={t("Close terminal")}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 16,
                      height: 16,
                      padding: 0,
                      background: "transparent",
                      border: "none",
                      borderRadius: "var(--radius-xs)",
                      color: "var(--text-muted)",
                      cursor: "pointer",
                      fontSize: 13,
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </div>
              </Tooltip>
            );
          })}
          <Tooltip content={t("New terminal")}>
            <button
              onClick={() => createTerminal(defaultCwd || "~")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 24,
                height: 24,
                padding: 0,
                background: "transparent",
                border: "none",
                borderRadius: "var(--radius-xs)",
                color: "var(--text-muted)",
                cursor: "pointer",
                fontSize: 16,
                flexShrink: 0,
              }}
            >
              +
            </button>
          </Tooltip>
        </div>
        <div style={{ display: "flex", alignItems: "center", flexShrink: 0, gap: 2 }}>
          {narrow ? (
            <>
              <Tooltip content={t("Half screen")}>
                <button
                  onClick={() => {
                    if (fullscreen) onToggleFullscreen();
                  }}
                  aria-label={t("Half screen")}
                  aria-pressed={!fullscreen}
                  style={terminalSizeButtonStyle(!fullscreen)}
                >
                  <ICONS.minimize size={14} />
                </button>
              </Tooltip>
              <Tooltip content={t("Full screen")}>
                <button
                  onClick={() => {
                    if (!fullscreen) onToggleFullscreen();
                  }}
                  aria-label={t("Full screen")}
                  aria-pressed={fullscreen}
                  style={terminalSizeButtonStyle(fullscreen)}
                >
                  <ICONS.maximize size={14} />
                </button>
              </Tooltip>
            </>
          ) : (
            <Tooltip content={t(fullscreen ? "Restore terminal" : "Maximize terminal")}>
              <button
                onClick={onToggleFullscreen}
                aria-label={t(fullscreen ? "Restore terminal" : "Maximize terminal")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 24,
                  height: 24,
                  padding: 0,
                  background: "transparent",
                  border: "none",
                  borderRadius: "var(--radius-xs)",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {fullscreen ? <ICONS.minimize size={14} /> : <ICONS.maximize size={14} />}
              </button>
            </Tooltip>
          )}
          <Tooltip content={t("Hide terminal")}>
            <button
              onClick={onClosePanel}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 24,
                height: 24,
                padding: 0,
                background: "transparent",
                border: "none",
                borderRadius: "var(--radius-xs)",
                color: "var(--text-muted)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </Tooltip>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          const split = tab.panes.length === 2;
          const ratio = split ? (splitRatio[tab.id] ?? 0.5) : 1;
          const focusedKey = tab.panes.includes(focusedPane[tab.id]) ? focusedPane[tab.id] : tab.panes[0];
          return (
            <div
              key={tab.id}
              style={{
                position: "absolute",
                inset: 0,
                display: active ? "flex" : "none",
                flexDirection: "row",
                minWidth: 0,
              }}
            >
              {tab.panes.map((paneKey, index) => (
                <Fragment key={paneKey}>
                  {index === 1 && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      onPointerDown={(e) => startSplitDrag(tab.id, ratio, e)}
                      className="w-[3px] shrink-0 cursor-col-resize bg-[var(--border)] transition-colors hover:bg-[var(--text-muted)]"
                    />
                  )}
                  <div
                    onMouseDown={() => {
                      if (focusedKey !== paneKey) setFocusedPane((prev) => ({ ...prev, [tab.id]: paneKey }));
                    }}
                    style={{ flex: split && index === 0 ? `0 0 ${ratio * 100}%` : "1 1 0%" }}
                    className={split ? "group relative flex min-w-0 flex-col" : "relative flex min-w-0 flex-col"}
                  >
                    <TerminalInstance
                      cwd={tab.cwd}
                      active={active}
                      focused={focusedKey === paneKey}
                      sessionId={tab.sessionIds[paneKey] ?? newSessionId()}
                      paneKey={paneKey}
                      killRegistry={killRegistryRef}
                      onPhaseChange={reportPanePhase}
                    />
                    {split && (
                      <button
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          closePane(tab.id, paneKey);
                        }}
                        aria-label={t("Close terminal")}
                        style={{ background: "var(--bg)" }}
                        className="absolute right-1.5 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-[var(--radius-xs)] text-[13px] leading-none text-[var(--text-muted)] transition-opacity hover:bg-[var(--bg-selected)] hover:text-[var(--text)]"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </Fragment>
              ))}
            </div>
          );
        })}
        {tabs.length === 0 && (
          <div
            style={{
              height: "100%",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              color: "var(--text-dim)",
              fontSize: 12,
            }}
          >
            <span>{t("No terminals yet")}</span>
            <button
              onClick={() => createTerminal(defaultCwd || "~")}
              style={{
                background: "var(--accent)",
                border: "none",
                borderRadius: "var(--radius-xs)",
                color: "#fff",
                padding: "4px 14px",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {t("New terminal")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function TerminalTabIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2.5" y="3.5" width="19" height="17" rx="2.5" />
      <path d="M7.3 9.4 L9.6 12.5 L7.3 15.6" />
      <line x1="12" y1="15.8" x2="16.5" y2="15.8" />
    </svg>
  );
}
