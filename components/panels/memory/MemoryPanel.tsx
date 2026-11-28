"use client";

import { useEffect, useRef } from "react";
import { discardMemoryDraft, memoryPanel, selectMemoryFile, useMemoryPanel } from "@/lib/client/memory-panel";
import { MainViewMasterDetail } from "../MainViewMasterDetail";
import { MemoryList } from "./MemoryList";
import { MemoryDetailPage } from "./MemoryDetailPage";
import { MemoryDraftPage } from "./MemoryDraftPage";

export function MemoryPanel({
  onExit,
  onOpenSettings,
  visible = true,
}: {
  onExit?: () => void;
  onOpenSettings: () => void;
  visible?: boolean;
}) {
  const { view } = useMemoryPanel();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    memoryPanel.open();
  }, []);

  const { creating, selectedFile } = view;

  const renderDetail = (onBack?: () => void) => {
    if (creating) return <MemoryDraftPage onBack={onBack ?? discardMemoryDraft} />;
    if (selectedFile === null) return null;
    return <MemoryDetailPage key={selectedFile} onBack={onBack} />;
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
        else selectMemoryFile(null);
      }}
      onExit={onExit}
      visible={visible}
      focusKey={creating ? "new" : (selectedFile ?? "")}
    />
  );
}
