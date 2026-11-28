"use client";

import { useId } from "react";
import { useI18n } from "@/hooks/useI18n";
import { TextArea, TextInput } from "@/components/settings/controls";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewGhostButton, MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { memoryCategoryFileName } from "@/lib/shared/memory-main-view";
import {
  discardMemoryDraft,
  saveMemoryDraft,
  setMemoryDraftContent,
  setMemoryDraftName,
  useMemoryPanel,
} from "@/lib/client/memory-panel";

export function MemoryDraftPage({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const { view } = useMemoryPanel();
  const { draftName, draftContent, draftSaving, createError } = view;
  const nameId = useId();

  const fileName = memoryCategoryFileName(draftName);
  const blocked = draftName.trim() !== "" && fileName === null;
  const dirty = draftName !== "" || draftContent !== "";
  const save = () => void saveMemoryDraft();

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={t("New category")}
        onBack={onBack}
        badge={dirty ? <MainViewDot tone="unsaved" label={t("Unsaved changes")} /> : null}
      />
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
          padding: "0 12px 12px",
        }}
      >
        <TextInput
          id={nameId}
          value={draftName}
          onChange={setMemoryDraftName}
          placeholder={t("File name")}
          mono
          invalid={blocked}
        />
        <TextArea
          value={draftContent}
          onChange={setMemoryDraftContent}
          mono
          style={{ flex: 1, minHeight: 0, width: "100%", resize: "none" }}
        />
      </div>
      <MainViewSaveBar
        state={{ dirty, saving: draftSaving, saveError: createError, blocked }}
        onRetry={save}
        blockedMessage={t("Memory file name must be a single .md file")}
        onBlockedClick={() => document.getElementById(nameId)?.focus()}
        actions={
          <>
            <MainViewGhostButton onClick={discardMemoryDraft}>{t("Discard")}</MainViewGhostButton>
            <MainViewPrimaryButton onClick={save} disabled={fileName === null || draftSaving}>
              {t("Save")}
            </MainViewPrimaryButton>
          </>
        }
      />
    </MainViewContainer>
  );
}
