"use client";

import { useId } from "react";
import { useI18n } from "@/hooks/useI18n";
import { Field, TextInput } from "@/components/settings/controls";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewDot } from "@/components/main-view/MainViewDot";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewGhostButton, MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { memoryNoteDraftProblems, memoryNoteFileName } from "@/lib/shared/memory-note";
import { MemoryNoteForm } from "./MemoryNoteForm";
import {
  discardMemoryDraft,
  isMemoryDraftDirty,
  memoryScopeOptions,
  patchMemoryDraft,
  saveMemoryDraft,
  setMemoryDraftFile,
  useMemoryPanel,
} from "@/lib/client/memory-panel";

export function MemoryDraftPage({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const { view } = useMemoryPanel();
  const { creatingFile, draft, draftSaving, createError } = view;
  const fileId = useId();

  const fileName = memoryNoteFileName(creatingFile);
  const blocked = creatingFile.trim() !== "" && fileName === null;
  const problems = draft === null ? [] : memoryNoteDraftProblems(draft);
  const dirty = isMemoryDraftDirty(view);
  const save = () => void saveMemoryDraft();

  return (
    <MainViewContainer>
      <MainViewDetailHeader
        title={t("New memory note")}
        onBack={onBack}
        badge={dirty ? <MainViewDot tone="unsaved" label={t("Unsaved changes")} /> : null}
      />
      <div
        data-scroll-wide
        style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 12px 12px" }}
      >
        {draft !== null && (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}>
            <Field label={t("File name")}>
              <TextInput
                id={fileId}
                mono
                value={creatingFile}
                onChange={setMemoryDraftFile}
                placeholder="memory-budget"
                invalid={blocked}
              />
            </Field>
            <MemoryNoteForm
              draft={draft}
              onChange={patchMemoryDraft}
              problems={problems}
              scopeOptions={memoryScopeOptions(view)}
            />
          </div>
        )}
      </div>
      <MainViewSaveBar
        state={{ dirty, saving: draftSaving, saveError: createError, blocked }}
        onRetry={save}
        blockedMessage={t("Memory note name must be a single .md file")}
        onBlockedClick={() => document.getElementById(fileId)?.focus()}
        actions={
          <>
            <MainViewGhostButton onClick={discardMemoryDraft}>{t("Discard")}</MainViewGhostButton>
            <MainViewPrimaryButton onClick={save} disabled={fileName === null || problems.length > 0 || draftSaving}>
              {t("Save")}
            </MainViewPrimaryButton>
          </>
        }
      />
    </MainViewContainer>
  );
}
