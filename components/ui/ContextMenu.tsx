"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useLongPressContextMenu } from "@/hooks/useLongPressContextMenu";
import { isTouchCompatMouseEvent } from "@/lib/client/touch-compat";
import styles from "./ContextMenu.module.css";

export interface ContextMenuItem {
  key: string;
  label?: string;
  ariaLabel?: string;
  onSelect: () => void;
  destructive?: boolean;
  separatorBefore?: boolean;
  disabled?: boolean;
}

interface ContextMenuState {
  id: string;
  x: number;
  y: number;
  items: ContextMenuItem[];
  scrollRoot: HTMLElement | Window | null;
}

interface ContextMenuOpenArgs {
  x: number;
  y: number;
  items: ContextMenuItem[];
  triggerElement?: HTMLElement | null;
}

interface ContextMenuContextValue {
  state: ContextMenuState | null;
  open: (args: ContextMenuOpenArgs) => void;
  close: () => void;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

let _idCounter = 0;
function nextId(): string {
  _idCounter += 1;
  return `ctx-${Date.now()}-${_idCounter}`;
}

const ESTIMATED_WIDTH = 220;
const ESTIMATED_HEIGHT_PER_ITEM = 24;
const EDGE_PADDING = 8;

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | Window {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body) {
    const style = typeof window !== "undefined" ? window.getComputedStyle(cur) : null;
    if (style) {
      const overflowY = style.overflowY;
      const overflowX = style.overflowX;
      const canScrollY =
        (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
        cur.scrollHeight > cur.clientHeight;
      const canScrollX =
        (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay") &&
        cur.scrollWidth > cur.clientWidth;
      if (canScrollY || canScrollX) return cur;
    }
    cur = cur.parentElement;
  }
  return window;
}

function isScrollInRoot(target: EventTarget | null, root: HTMLElement | Window | null): boolean {
  if (!target) return false;
  if (root === null) return true;
  if (root === window) {
    return (
      target === window || target === document || (target instanceof HTMLElement && target === document.documentElement)
    );
  }
  if (!(target instanceof Node)) return false;
  if (target === root) return true;
  return (root as HTMLElement).contains(target);
}

export function ContextMenuProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ContextMenuState | null>(null);
  const stateRef = useRef<ContextMenuState | null>(null);
  stateRef.current = state;

  const close = useCallback(() => {
    stateRef.current = null;
    setState(null);
  }, []);

  useLongPressContextMenu(true);

  const open = useCallback((args: ContextMenuOpenArgs) => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const separators = args.items.filter((i) => i.separatorBefore).length;
    const totalH = args.items.length * ESTIMATED_HEIGHT_PER_ITEM + separators * 9;
    const x = Math.min(args.x, vw - ESTIMATED_WIDTH - EDGE_PADDING);
    const y = Math.min(args.y, vh - totalH - EDGE_PADDING);
    const scrollRoot = args.triggerElement ? findScrollableAncestor(args.triggerElement) : null;
    setState({
      id: nextId(),
      x: Math.max(EDGE_PADDING, x),
      y: Math.max(EDGE_PADDING, y),
      items: args.items,
      scrollRoot,
    });
  }, []);

  useEffect(() => {
    if (!state) return;

    const closesOn = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return target.closest("[data-pi-context-menu]") === null;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (isTouchCompatMouseEvent()) return;
      if (closesOn(e.target)) close();
    };
    const onTouchStart = (e: TouchEvent) => {
      if (closesOn(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    const onScroll = (e: Event) => {
      if (isScrollInRoot(e.target, state.scrollRoot)) close();
    };
    const onResize = () => close();

    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("touchstart", onTouchStart, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("touchstart", onTouchStart, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize, true);
    };
  }, [state, close]);

  const value = useMemo<ContextMenuContextValue>(() => ({ state, open, close }), [state, open, close]);

  return (
    <ContextMenuContext.Provider value={value}>
      {children}
      {state && <ContextMenuView state={state} onItem={close} />}
    </ContextMenuContext.Provider>
  );
}

export function useContextMenu(): ContextMenuContextValue {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) throw new Error("useContextMenu must be used within ContextMenuProvider");
  return ctx;
}

export function useOptionalContextMenu(): ContextMenuContextValue | null {
  return useContext(ContextMenuContext);
}

function ContextMenuView({ state, onItem }: { state: ContextMenuState; onItem: () => void }) {
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    setPortalEl(document.body);
  }, []);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = el.getBoundingClientRect();
    let x = state.x;
    let y = state.y;
    if (x + rect.width > vw - EDGE_PADDING) x = vw - rect.width - EDGE_PADDING;
    if (y + rect.height > vh - EDGE_PADDING) y = vh - rect.height - EDGE_PADDING;
    el.style.left = `${Math.max(EDGE_PADDING, x)}px`;
    el.style.top = `${Math.max(EDGE_PADDING, y)}px`;
  }, [portalEl, state.id, state.x, state.y]);

  if (!portalEl) return null;

  return createPortal(
    <div
      data-pi-context-menu
      data-hit-surface
      ref={menuRef}
      role="menu"
      className={styles.menu}
      style={{ left: state.x, top: state.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {state.items.map((it) => (
        <ContextMenuRow key={it.key} item={it} onPick={onItem} />
      ))}
    </div>,
    portalEl,
  );
}

function ContextMenuRow({ item, onPick }: { item: ContextMenuItem; onPick: () => void }) {
  if (item.separatorBefore) {
    return (
      <>
        <div role="separator" className={styles.separator} />
        <RowInner item={item} onPick={onPick} />
      </>
    );
  }
  return <RowInner item={item} onPick={onPick} />;
}

function RowInner({ item, onPick }: { item: ContextMenuItem; onPick: () => void }) {
  return (
    <div
      role="menuitem"
      data-hit
      aria-label={item.ariaLabel ?? item.label}
      aria-disabled={item.disabled}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (item.disabled) return;
        item.onSelect();
        onPick();
      }}
      className={[styles.row, item.disabled ? styles.rowDisabled : "", item.destructive ? styles.rowDestructive : ""]
        .filter(Boolean)
        .join(" ")}
    >
      {item.label}
    </div>
  );
}
