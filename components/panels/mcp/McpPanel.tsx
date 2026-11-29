"use client";

import { useEffect, useRef } from "react";
import { discardMcpForm, mcpPanel, useMcpPanel } from "@/lib/client/mcp-panel";
import { MainViewMasterDetail } from "../MainViewMasterDetail";
import { McpList } from "./McpList";
import { McpFormPage } from "./McpFormPage";
import { McpImportPage } from "./McpImportPage";

export function McpPanel({
  onExit,
  visible = true,
}: {
  onExit?: () => void;
  visible?: boolean;
}) {
  const { view } = useMcpPanel();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mcpPanel.open();
  }, []);

  const { creating, editingId, importing, selectedId } = view;
  const hasDetail = creating || importing || editingId !== null || selectedId !== null;

  const clearDetail = () => {
    if (creating || editingId !== null || selectedId !== null) {
      discardMcpForm();
      return;
    }
    mcpPanel.patch({ importing: false, importText: "", importError: null });
  };

  const renderDetail = (onBack?: () => void) => {
    if (importing) return <McpImportPage onBack={onBack} />;
    if (creating || editingId !== null || selectedId !== null) {
      return <McpFormPage key={editingId ?? "create"} onBack={onBack} />;
    }
    return null;
  };

  return (
    <MainViewMasterDetail
      containerRef={containerRef}
      titleKey={null}
      onBack={null}
      list={<McpList />}
      detail={renderDetail}
      hasDetail={hasDetail}
      onClearDetail={clearDetail}
      onExit={onExit}
      visible={visible}
      focusKey={creating ? "create" : editingId ?? (importing ? "import" : selectedId ?? "")}
    />
  );
}
