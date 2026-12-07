"use client";

import { useI18n } from "@/hooks/useI18n";
import { TrashIcon } from "@/components/ui/icons";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { MainViewDangerIconButton } from "@/components/main-view/MainViewDangerIconButton";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewState } from "@/components/main-view/MainViewState";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { MainViewNameBadge } from "@/components/main-view/MainViewNameBadge";
import { selectMainViewContentPhase } from "@/lib/shared/main-view-list-state";
import { requestMainViewLeave } from "@/lib/client/main-view-leave";
import { memoryNoteDraftProblems, serializeMemoryNote } from "@/lib/shared/memory-note";
import { memoryNoteDraftOf } from "@/lib/shared/memory-view";
import { MemoryConflictDialog } from "./MemoryConflictDialog";
import { MemoryNoteForm } from "./MemoryNoteForm";
import { useMemoryScopeLabel, useMemoryStateLabel } from "./memory-labels";
import styles from "./memory.module.css";
import {
  deleteMemoryNote,
  isMemoryContentDirty,
  memoryPanel,
  memoryScopeOptions,
  patchMemoryDraft,
  reloadMemoryNoteContent,
  saveMemoryNote,
  useMemoryPanel,
} from "@/lib/client/memory-panel";

const EMPTY_CONTENT_DRAFT = memoryNoteDraftOf({
  file: "",
  title: "",
  summary: "",
  scope: "machine",
  state: "unverified",
  checked: null,
  sources: [],
  pinned: false,
  body: "",
});

export function MemoryDetailPage({
  onBack,
  onOpenSession,
}: {
  onBack?: () => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t } = useI18n();
  const scopeLabel = useMemoryScopeLabel();
  const stateLabel = useMemoryStateLabel();
  const confirm = useConfirm();
  const toast = useToast();
  const { view } = useMemoryPanel();
  const { selectedFile, detailLoading, detailError, draft, sources, saving, saveError, deleting, conflict } =
    view;

  if (selectedFile === null) return null;

  const archived = view.selectedArchived;
  const dirty = isMemoryContentDirty(view);
  const problems = draft === null ? [] : memoryNoteDraftProblems(draft);
  const phase = selectMainViewContentPhase({
    loaded: !detailLoading && draft !== null,
    error: detailError,
  });
  const save = () => void saveMemoryNote();

  const remove = async () => {
    const ok = await confirm({
      title: t('Delete "{file}"', { file: selectedFile }),
      description: t("Its file is removed; nothing else in memory is touched."),
      destructive: true,
    });
    if (!ok) return;
    await deleteMemoryNote(selectedFile);
    const deleteError = memoryPanel.get().deleteError;
    if (deleteError !== null) toast.show({ kind: "error", message: deleteError });
  };

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={draft?.title || selectedFile}
        onBack={onBack ? () => void handleBack(onBack) : null}
        badge={
          archived ? (
            <MainViewNameBadge>{t("Archived")}</MainViewNameBadge>
          ) : dirty ? (
            <MainViewDot tone="unsaved" label={t("Unsaved changes")} />
          ) : null
        }
        actions={
          archived ? null : (
            <MainViewDangerIconButton
              label={t("Delete")}
              icon={<TrashIcon width={12} height={12} />}
              disabled={deleting}
              onClick={() => void remove()}
            />
          )
        }
        meta={
          archived && draft !== null ? (
            <span className={styles.hint}>
              {scopeLabel(draft.scope)} · {stateLabel(draft.state)}
              {draft.checked !== null ? ` · ${draft.checked}` : ""}
            </span>
          ) : null
        }
      />
      <div
        data-scroll-wide
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 12px 12px" }}
      >
        {phase === "ready" && draft !== null ? (
          archived ? (
            <div className={styles.form}>
              <div className={styles.archivedBody}>{draft.body}</div>
              {sources.length > 0 && (
                <div className={styles.sources}>
                  {sources.map((source) =>
                    source.resolvable ? (
                      <button
                        key={source.raw}
                        type="button"
                        className={styles.sourceLink}
                        onClick={() => onOpenSession(source.sessionId)}
                      >
                        {source.raw}
                      </button>
                    ) : (
                      <span key={source.raw} className={`${styles.sourceRaw} ${styles.sourceMissing}`}>
                        {source.raw} · {t("Session not found")}
                      </span>
                    ),
                  )}
                </div>
              )}
            </div>
          ) : (
            <MemoryNoteForm
              draft={draft}
              onChange={patchMemoryDraft}
              problems={problems}
              scopeOptions={memoryScopeOptions(view)}
              sources={sources}
              onOpenSession={onOpenSession}
            />
          )
        ) : (
          <MainViewState
            phase={phase}
            skeletonRows={4}
            errorMessage={detailError}
            onRetry={reloadMemoryNoteContent}
          />
        )}
      </div>
      {!archived && (
        <MainViewSaveBar
          state={{ dirty, saving, saveError, blocked: problems.length > 0 }}
          onRetry={save}
          blockedMessage={t("Fix the highlighted field")}
          actions={
            dirty || saving || saveError !== null ? (
              <MainViewPrimaryButton onClick={save} disabled={saving || !dirty || problems.length > 0}>
                {t("Save")}
              </MainViewPrimaryButton>
            ) : null
          }
        />
      )}
      {conflict && (
        <MemoryConflictDialog
          conflict={conflict}
          myContent={serializeMemoryNote(draft ?? EMPTY_CONTENT_DRAFT)}
        />
      )}
    </MainViewContainer>
  );
}

async function handleBack(onBack: () => void): Promise<void> {
  if (await requestMainViewLeave({ view: "memory", intent: "select_object" })) onBack();
}
