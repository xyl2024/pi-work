"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ICONS } from "@/components/ui/icons";
import { SecondaryButton } from "@/components/settings/controls";
import { closeCwdSettingsPanel } from "@/lib/client/cwd-settings-panel-opener";
import { decideLoadMoreOnScroll, mergePage } from "@/lib/shared/sidebar-paging";
import { sessionDisplayTitle } from "@/lib/shared/session-title";
import type { SessionInfo, SessionSearchPagedResult, Workspace } from "@/lib/shared/types";
import styles from "./SessionsSection.module.css";

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 220;
const LOAD_MORE_THRESHOLD_PX = 24;
const MATCH_MARKER = "\u0000";
const SCROLL_CONTAINER_SELECTOR = "[data-scroll-wide]";

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface SessionsSectionProps {
  cwd: string;
  workspace: Workspace;
  onSelectSession: (session: SessionInfo) => void;
}

interface PageState {
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  rows: SessionSearchPagedResult[];
  nextCursor: string | null;
}

const INITIAL_PAGE: PageState = {
  loading: true,
  loadingMore: false,
  error: null,
  rows: [],
  nextCursor: null,
};

function relativeTime(modified: string, t: Translate): string {
  const timestamp = new Date(modified).getTime();
  if (!Number.isFinite(timestamp)) return "";
  const elapsed = Date.now() - timestamp;
  if (elapsed < 60_000) return t("just now");
  if (elapsed < 3_600_000) return t("{n} minutes ago", { n: Math.floor(elapsed / 60_000) });
  if (elapsed < 86_400_000) return t("{n} hours ago", { n: Math.floor(elapsed / 3_600_000) });
  return t("{n} days ago", { n: Math.floor(elapsed / 86_400_000) });
}

function snippetParts(snippet: string): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  let rest = snippet;
  while (rest.length > 0) {
    const start = rest.indexOf(MATCH_MARKER);
    if (start === -1) {
      parts.push({ text: rest, match: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), match: false });
    rest = rest.slice(start + 1);
    const end = rest.indexOf(MATCH_MARKER);
    if (end === -1) {
      parts.push({ text: rest, match: true });
      break;
    }
    parts.push({ text: rest.slice(0, end), match: true });
    rest = rest.slice(end + 1);
  }
  return parts;
}

export function SessionsSection({ cwd, workspace, onSelectSession }: SessionsSectionProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [page, setPage] = useState<PageState>(INITIAL_PAGE);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query]);

  const fetchPage = useCallback(
    async (cursor: string | null, mode: "reset" | "append") => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setPage((prev) => ({
        ...prev,
        loading: mode === "reset",
        loadingMore: mode === "append",
        error: null,
        rows: mode === "reset" ? [] : prev.rows,
      }));

      try {
        const params = new URLSearchParams({ cwd, limit: String(PAGE_SIZE) });
        if (cursor) params.set("cursor", cursor);
        if (debouncedQuery) params.set("q", debouncedQuery);

        const response = await fetch(`/api/sessions?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error ?? `HTTP ${response.status}`);
        }
        const data = (await response.json()) as {
          sessions?: SessionSearchPagedResult[];
          nextCursor?: string | null;
        };
        if (controller.signal.aborted) return;

        setPage((prev) => ({
          loading: false,
          loadingMore: false,
          error: null,
          rows: mergePage(prev.rows, data.sessions ?? [], (row) => row.id),
          nextCursor: data.nextCursor ?? null,
        }));
      } catch (error) {
        if (controller.signal.aborted) return;
        setPage((prev) => ({
          ...prev,
          loading: false,
          loadingMore: false,
          error:
            error instanceof Error && error.message
              ? error.message
              : t("Failed to load sessions"),
        }));
      }
    },
    [cwd, debouncedQuery, t],
  );

  useEffect(() => {
    void fetchPage(null, "reset");
    const scroller = rootRef.current?.closest<HTMLElement>(SCROLL_CONTAINER_SELECTOR);
    if (scroller) scroller.scrollTop = 0;
  }, [fetchPage]);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const scroller = rootRef.current?.closest<HTMLElement>(SCROLL_CONTAINER_SELECTOR) ?? rootRef.current;
    if (!scroller) return;

    const onScroll = () => {
      const current = pageRef.current;
      const shouldLoad = decideLoadMoreOnScroll({
        metrics: {
          scrollHeight: scroller.scrollHeight,
          scrollTop: scroller.scrollTop,
          clientHeight: scroller.clientHeight,
        },
        thresholdPx: LOAD_MORE_THRESHOLD_PX,
        hasMore: current.nextCursor !== null,
        loading: current.loading || current.loadingMore,
        rowCount: current.rows.length,
      });
      if (shouldLoad && current.nextCursor) void fetchPage(current.nextCursor, "append");
    };

    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [fetchPage]);

  const openSession = useCallback(
    (session: SessionSearchPagedResult) => {
      closeCwdSettingsPanel();
      onSelectSession(session);
    },
    [onSelectSession],
  );

  const rows = page.rows;
  const showEmpty = !page.loading && !page.error && rows.length === 0;

  return (
    <div ref={rootRef} className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.searchField}>
          <ICONS.search size={13} className={styles.searchIcon} />
          <input
            type="text"
            className={styles.searchInput}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search by name or content...")}
            aria-label={t("Search sessions...")}
          />
          {query.length > 0 && (
            <button
              type="button"
              className={styles.clearButton}
              onClick={() => setQuery("")}
              aria-label={t("Clear")}
            >
              <ICONS.close size={12} />
            </button>
          )}
        </div>
        <p className={styles.totals}>
          {t("{total} sessions · {running} running", {
            total: workspace.totalSessions,
            running: workspace.runningCount,
          })}
        </p>
      </div>

      <div className={styles.list}>
        {page.loading && <p className={styles.state}>{t("Loading sessions...")}</p>}

        {page.error && (
          <div className={styles.state}>
            <p className={styles.error}>{page.error}</p>
            <SecondaryButton onClick={() => void fetchPage(null, "reset")}>
              {t("Retry")}
            </SecondaryButton>
          </div>
        )}

        {showEmpty && (
          <div className={styles.state}>
            <p className={styles.stateText}>
              {debouncedQuery ? t("No sessions found") : t("No sessions yet")}
            </p>
            {debouncedQuery && (
              <SecondaryButton onClick={() => setQuery("")}>{t("Clear search")}</SecondaryButton>
            )}
          </div>
        )}

        {rows.map((row) => (
          <SessionRow key={row.id} row={row} query={debouncedQuery} onOpen={openSession} />
        ))}

        {page.loadingMore && <p className={styles.state}>{t("Loading...")}</p>}

        {!page.loading && !page.loadingMore && rows.length > 0 && page.nextCursor === null && (
          <p className={styles.state}>{t("End of results")}</p>
        )}
      </div>
    </div>
  );
}

function SessionRow({
  row,
  query,
  onOpen,
}: {
  row: SessionSearchPagedResult;
  query: string;
  onOpen: (row: SessionSearchPagedResult) => void;
}) {
  const { t } = useI18n();
  const parts = query ? snippetParts(row.snippet) : [];

  return (
    <button type="button" className={styles.row} onClick={() => onOpen(row)}>
      <span className={styles.rowHead}>
        {row.running && <span role="img" aria-label={t("Running")} className={styles.runningDot} />}
        <span className={styles.rowTitle}>{sessionDisplayTitle(row)}</span>
        <span className={styles.rowTime}>{relativeTime(row.modified, t)}</span>
      </span>
      {query && parts.length > 0 ? (
        <span className={styles.rowSnippet}>
          {row.matchLocation === "name" && <span className={styles.matchTag}>{t("Name")}</span>}
          {parts.map((part, index) =>
            part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
          )}
          {row.matchCount > 1 && (
            <span className={styles.matchCount}>{t("{n} matches", { n: row.matchCount })}</span>
          )}
        </span>
      ) : (
        row.firstMessage && <span className={styles.rowSnippet}>{row.firstMessage}</span>
      )}
    </button>
  );
}
