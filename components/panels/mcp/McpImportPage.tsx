"use client";

import { useI18n } from "@/hooks/useI18n";
import { Field, TextArea } from "@/components/settings/controls";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewDetailHeader } from "@/components/main-view/MainViewDetailHeader";
import { MainViewSaveBar } from "@/components/main-view/MainViewSaveBar";
import { MainViewGhostButton, MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";
import { discardMcpImport, runMcpImport, setMcpImportText, useMcpPanel } from "@/lib/client/mcp-panel";

export function McpImportPage({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const { view } = useMcpPanel();
  const { importText, importError, importRunning } = view;

  return (
    <MainViewContainer>
      <MainViewDetailHeader title={t("Import JSON")} onBack={onBack} />
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: "0 16px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <Field label="mcpServers" hint={t("Paste a Claude Desktop / Claude Code mcpServers snippet")}>
          <TextArea
            value={importText}
            onChange={setMcpImportText}
            mono
            placeholder={'{ "mcpServers": { "deepwiki": { "url": "https://mcp.deepwiki.com/mcp" } } }'}
            style={{ minHeight: 200 }}
          />
        </Field>
        {importError !== null && (
          <span role="alert" style={{ fontSize: 12, color: "var(--error)" }}>
            {importError}
          </span>
        )}
      </div>
      <MainViewSaveBar
        state={{ dirty: false, saving: importRunning, saveError: null, blocked: false }}
        actions={
          <>
            <MainViewGhostButton onClick={discardMcpImport} disabled={importRunning}>
              {t("Cancel")}
            </MainViewGhostButton>
            <MainViewPrimaryButton onClick={() => void runMcpImport()} disabled={importRunning}>
              {t("Import")}
            </MainViewPrimaryButton>
          </>
        }
      />
    </MainViewContainer>
  );
}
