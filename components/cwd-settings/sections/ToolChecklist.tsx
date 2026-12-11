"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Tooltip } from "@/components/ui/Tooltip";
import { ToolCheckRow } from "@/components/ui/ToolPicker";
import { escapeLayers } from "@/lib/client/escape-layer";
import type { ToolSelection } from "@/lib/shared/types";
import {
  buildToolChecklistRows,
  expandToolPatterns,
  isToolChecklistRowChecked,
  toggleSelectionEntry,
} from "@/lib/shared/tool-selection";
import styles from "./ToolChecklist.module.css";

const SEARCH_ESCAPE_LAYER = "cwd-tool-search";

export interface ToolOption {
  name: string;
  description?: string | null;
}

export function ToolChecklist({
  tools,
  selection,
  onChange,
}: {
  tools: readonly ToolOption[];
  selection: ToolSelection;
  onChange: (next: ToolSelection) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const itemRefs = useRef<(HTMLLabelElement | null)[]>([]);

  const allNames = useMemo(() => tools.map((tool) => tool.name), [tools]);
  const rows = useMemo(
    () =>
      buildToolChecklistRows(tools, (count) => t("Bound tool family — toggled together ({count} tools)", { count })),
    [tools, t],
  );
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? rows.filter((row) => `${row.name} ${row.description ?? ""}`.toLowerCase().includes(needle)) : rows;
  }, [query, rows]);
  const raw = useMemo<readonly string[]>(() => (selection === "all" ? allNames : selection), [selection, allNames]);
  const selectedSet = useMemo(
    () => new Set(selection === "all" ? allNames : expandToolPatterns(selection, allNames)),
    [selection, allNames],
  );

  useEffect(() => {
    setActiveIndex((index) => (index >= filteredRows.length ? -1 : index));
  }, [filteredRows.length]);

  useEffect(() => {
    if (activeIndex < 0) return;
    itemRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  useEffect(() => {
    if (!searchFocused || query.length === 0) return;
    return escapeLayers.push(SEARCH_ESCAPE_LAYER);
  }, [query.length, searchFocused]);

  const toggle = (name: string, checked: boolean) => {
    if (allNames.length === 0) return;
    const next = toggleSelectionEntry(raw, name, checked, allNames);
    const expanded = expandToolPatterns(next, allNames);
    onChange(expanded.length === allNames.length ? "all" : next);
  };

  const moveFocus = (delta: number) => {
    const count = filteredRows.length;
    if (count === 0) return;
    setActiveIndex((index) => {
      if (index < 0) return delta > 0 ? 0 : count - 1;
      return (index + delta + count) % count;
    });
  };

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      if (query.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      return;
    }
    if (event.key === "Enter") {
      const row = filteredRows[activeIndex];
      if (!row) return;
      event.preventDefault();
      toggle(row.name, !isToolChecklistRowChecked(row, selectedSet, allNames));
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      moveFocus(-1);
    }
  };

  return (
    <div className={styles.checklist}>
      <div className={styles.search}>
        <span aria-hidden="true" className={styles.searchIcon}>
          ⌕
        </span>
        <input
          className={styles.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleSearchKeyDown}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder={t("Search tools...")}
          spellCheck={false}
        />
      </div>

      <div className={styles.startPoints}>
        <button
          type="button"
          className={styles.startPoint}
          aria-pressed={selection === "all"}
          onClick={() => onChange("all")}
        >
          {t("All tools")}
        </button>
        <button
          type="button"
          className={styles.startPoint}
          aria-pressed={selection !== "all"}
          onClick={() => onChange([])}
        >
          {t("Custom selection ({count}/{total})", { count: selectedSet.size, total: tools.length })}
        </button>
      </div>

      <div className={styles.grid} data-hide-v-scrollbar>
        {filteredRows.length === 0 ? (
          <p className={styles.empty}>{t("No matches")}</p>
        ) : (
          filteredRows.map((row, index) => {
            const checked = isToolChecklistRowChecked(row, selectedSet, allNames);
            const item = (
              <ToolCheckRow
                key={row.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                name={row.name}
                checked={checked}
                focused={activeIndex === index}
                memberCount={row.group ? row.memberCount : 0}
                onChange={(value) => toggle(row.name, value)}
              />
            );
            return row.description ? (
              <Tooltip key={row.key} content={row.description} side="top">
                {item}
              </Tooltip>
            ) : (
              item
            );
          })
        )}
      </div>
    </div>
  );
}
