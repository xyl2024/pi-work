"use client";

import { useI18n } from "@/hooks/useI18n";
import { IconButton } from "@/components/ui/IconButton";
import { TrashIcon } from "@/components/ui/icons";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toast";
import { TextArea } from "@/components/settings/controls";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { requestMainViewLeave } from "@/lib/client/main-view-leave";
import { MemoryConflictDialog } from "./MemoryConflictDialog";
import {
  deleteMemoryCategory,
  isMemoryContentDirty,
  memoryPanel,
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
    <div style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <MainViewDetailHeader
        title={selectedFile}
        mono
        onBack={onBack ? () => void handleBack(onBack) : null}
        actions={
          isIndex ? null : (
            <IconButton
              label={t("Delete")}
              size="xs"
              disabled={deleting}
              onClick={() => void remove()}
              icon={<TrashIcon width={12} height={12} />}
              style={{ color: "var(--error)" }}
            />
          )
        }
      />
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "0 12px 12px" }}>
        {detailLoading ? (
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("Loading...")}</div>
        ) : detailError ? (
          <div style={{ fontSize: 12, color: "var(--error)", wordBreak: "break-word" }}>{detailError}</div>
        ) : (
          <TextArea
            value={content}
            onChange={setMemoryContent}
            mono
            style={{ flex: 1, minHeight: 0, width: "100%", resize: "none" }}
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
    </div>
  );
}

async function handleBack(onBack: () => void): Promise<void> {
  if (await requestMainViewLeave({ view: "memory", intent: "select_task" })) onBack();
}
