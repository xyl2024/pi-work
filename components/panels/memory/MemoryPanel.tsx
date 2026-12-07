"use client";

import { useEffect, useRef } from "react";
import {
  discardMemoryDraft,
  memoryPanel,
  selectMemoryNote,
  setMemoryCwd,
  useMemoryPanel,
} from "@/lib/client/memory-panel";
import { MainViewMasterDetail } from "../MainViewMasterDetail";
import { MemoryList } from "./MemoryList";
import { MemoryDetailPage } from "./MemoryDetailPage";
import { MemoryDraftPage } from "./MemoryDraftPage";
import { MemoryDigestPage } from "./MemoryDigestPage";

export function MemoryPanel({
  cwd,
  onExit,
  onOpenSettings,
  onOpenSession,
  visible = true,
}: {
  cwd: string | null;
  onExit?: () => void;
  onOpenSettings: () => void;
  onOpenSession: (sessionId: string) => void;
  visible?: boolean;
}) {
  const { view } = useMemoryPanel();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMemoryCwd(cwd);
  }, [cwd]);

  useEffect(() => {
    memoryPanel.open();
  }, []);

  const { creating, selectedFile } = view;

  const renderDetail = (onBack?: () => void) => {
    if (creating) return <MemoryDraftPage onBack={onBack ?? discardMemoryDraft} />;
    if (selectedFile !== null) {
      return <MemoryDetailPage key={selectedFile} onBack={onBack} onOpenSession={onOpenSession} />;
    }
    return <MemoryDigestPage />;
  };

  return (
    <MainViewMasterDetail
      containerRef={containerRef}
      titleKey={null}
      onBack={null}
      list={<MemoryList onOpenSettings={onOpenSettings} />}
      detail={renderDetail}
      hasDetail={creating || selectedFile !== null}
      onClearDetail={() => {
        if (creating) discardMemoryDraft();
        else selectMemoryNote(null);
      }}
      onExit={onExit}
      visible={visible}
      focusKey={creating ? "new" : (selectedFile ?? "digest")}
    />
  );
}
