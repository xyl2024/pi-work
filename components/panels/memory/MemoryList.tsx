"use client";

import { useMemo } from "react";
import { useI18n } from "@/hooks/useI18n";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewList } from "@/components/main-view/MainViewList";
import { MainViewListRow } from "@/components/main-view/MainViewListRow";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewNameBadge } from "@/components/main-view/MainViewNameBadge";
import { MainViewChip } from "@/components/main-view/MainViewChip";
import { MainViewSelect } from "@/components/main-view/MainViewSelect";
import { PrimaryButton } from "@/components/settings/controls";
import { mainViewListSettled } from "@/lib/shared/main-view-list-state";
import {
  reloadMemoryNotes,
  memoryScopeOptions,
  memoryVisibleNotes,
  selectMemoryNote,
  setMemoryArchivedView,
  setMemoryQuery,
  setMemoryScopeFilter,
  setMemoryStateFilter,
  startMemoryNoteDraft,
  useMemoryPanel,
} from "@/lib/client/memory-panel";
import { memoryStateColor, useMemoryScopeLabel, useMemoryStateLabel } from "./memory-labels";
import styles from "./memory.module.css";

const STATE_FILTERS = ["all", "verified", "unverified"] as const;

export function MemoryList({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t } = useI18n();
  const scopeLabel = useMemoryScopeLabel();
  const stateLabel = useMemoryStateLabel();
  const { view } = useMemoryPanel();
  const { loaded, loadError, disabled, notes, archivedView, scopeFilter, stateFilter, query } = view;

  const visible = useMemo(() => memoryVisibleNotes(view), [view]);
  const scopes = useMemo(() => memoryScopeOptions(view), [view]);
  const canCreate = loaded && loadError === null && !disabled;

  return (
    <MainViewContainer>
      <MainViewHeader
        title={t("Memory")}
        count={notes.length > 0 ? t("{n} notes", { n: notes.length }) : null}
        onNew={canCreate ? () => void startMemoryNoteDraft() : null}
        newLabel={t("New note")}
        chips={
          <>
            {STATE_FILTERS.map((filter) => (
              <MainViewChip
                key={filter}
                label={filter === "all" ? t("All") : stateLabel(filter)}
                active={!archivedView && stateFilter === filter}
                onClick={() => {
                  setMemoryArchivedView(false);
                  setMemoryStateFilter(filter);
                }}
              />
            ))}
            <MainViewChip
              label={t("Archived")}
              active={archivedView}
              onClick={() => {
                setMemoryStateFilter("all");
                setMemoryArchivedView(!archivedView);
              }}
            />
            <MainViewSelect
              label={t("Filter by scope")}
              value={scopeFilter}
              onChange={setMemoryScopeFilter}
              options={[
                { value: "all", label: t("All scopes") },
                ...scopes.map((scope) => ({ value: scope, label: scopeLabel(scope) })),
              ]}
            />
          </>
        }
        search={{
          value: query,
          onChange: setMemoryQuery,
          placeholder: t("Search memory notes..."),
        }}
      />
      <MainViewList
        ids={visible.map((note) => note.file)}
        selectedId={view.selectedFile}
        onSelect={(file) => selectMemoryNote(file, { archived: archivedView })}
        listState={{
          loaded: mainViewListSettled(loaded, loadError),
          error: loadError,
          totalCount: archivedView ? view.archivedNotes.length : notes.length,
          visibleCount: visible.length,
          query,
        }}
        onRetry={reloadMemoryNotes}
        onClearSearch={() => setMemoryQuery("")}
        empty={
          disabled ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "var(--space-2)",
              }}
            >
              <span>{t("Memory is disabled")}</span>
              <span>{t("Turn memory on in settings to see and edit notes here.")}</span>
              <PrimaryButton onClick={onOpenSettings}>{t("Open in settings")}</PrimaryButton>
            </div>
          ) : archivedView ? (
            t("Nothing archived yet.")
          ) : (
            t("No memory notes yet.")
          )
        }
        rows={visible.map((note) => (
          <MainViewListRow
            key={note.file}
            id={note.file}
            name={note.title}
            dot={{ color: memoryStateColor(note.state), label: stateLabel(note.state) }}
            nameSuffix={note.pinned ? <MainViewNameBadge>{t("Pinned")}</MainViewNameBadge> : null}
            description={
              <span className={styles.rowMeta}>
                {note.summary} · {scopeLabel(note.scope)}
                {note.checked !== null ? ` · ${note.checked}` : ""}
              </span>
            }
          />
        ))}
      />
    </MainViewContainer>
  );
}
