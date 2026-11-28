"use client";

import { useI18n } from "@/hooks/useI18n";
import { TrashIcon } from "@/components/ui/icons";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { TextArea } from "@/components/settings/controls";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { MainViewDangerIconButton } from "@/components/main-view/MainViewDangerIconButton";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewState } from "@/components/main-view/MainViewState";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { selectMainViewContentPhase } from "@/lib/shared/main-view-list-state";
import { requestMainViewLeave } from "@/lib/client/main-view-leave";
import { MemoryConflictDialog } from "./MemoryConflictDialog";
import {
  deleteMemoryCategory,
  isMemoryContentDirty,
  memoryPanel,
  reloadMemoryFileContent,
  saveMemoryChanges,
  setMemoryContent,
  useMemoryPanel,
} from "@/lib/client/memory-panel";

export function MemoryDetailPage({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const toast = useToast();
  const { view } = useMemoryPanel();
  const { selectedFile, detailLoading, detailError, content, saving, saveError, deleting, conflict } = view;
  const dirty = isMemoryContentDirty(view);

  if (selectedFile === null) return null;

  const isIndex = selectedFile === "INDEX.md";
  const save = () => void saveMemoryChanges();
  const phase = selectMainViewContentPhase({ loaded: !detailLoading, error: detailError });

  const remove = async () => {
    const ok = await confirm({
      title: t('Delete "{file}"', { file: selectedFile }),
      description: t("Its registration line in the memory index will also be removed."),
      destructive: true,
    });
    if (!ok) return;
    await deleteMemoryCategory(selectedFile);
    const deleteError = memoryPanel.get().deleteError;
    if (deleteError !== null) toast.show({ kind: "error", message: deleteError });
  };

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={selectedFile}
        mono
        onBack={onBack ? () => void handleBack(onBack) : null}
        badge={dirty ? <MainViewDot tone="unsaved" label={t("Unsaved changes")} /> : null}
        actions={
          isIndex ? null : (
            <MainViewDangerIconButton
              label={t("Delete")}
              icon={<TrashIcon width={12} height={12} />}
              disabled={deleting}
              onClick={() => void remove()}
            />
          )
        }
      />
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "0 12px 12px" }}>
        {phase === "ready" ? (
          <TextArea
            value={content}
            onChange={setMemoryContent}
            mono
            style={{ flex: 1, minHeight: 0, width: "100%", resize: "none" }}
          />
        ) : (
          <MainViewState
            phase={phase}
            skeletonRows={4}
            errorMessage={detailError}
            onRetry={reloadMemoryFileContent}
          />
        )}
      </div>
      <MainViewSaveBar
        state={{ dirty, saving, saveError, blocked: false }}
        onRetry={save}
        actions={
          dirty || saving || saveError !== null ? (
            <MainViewPrimaryButton onClick={save} disabled={saving || !dirty}>
              {t("Save")}
            </MainViewPrimaryButton>
          ) : null
        }
      />
      {conflict && <MemoryConflictDialog conflict={conflict} myContent={content} />}
    </MainViewContainer>
  );
}

async function handleBack(onBack: () => void): Promise<void> {
  if (await requestMainViewLeave({ view: "memory", intent: "select_object" })) onBack();
}
