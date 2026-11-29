"use client";

import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { useI18n } from "@/hooks/useI18n";
import { useTheme } from "@/hooks/useTheme";
import { useMonacoLoader } from "@/hooks/useMonacoLoader";
import { PI_WORK_DARK_THEME_NAME } from "@/lib/client/monaco-theme";
import { toolArgsSkeleton } from "@/lib/shared/mcp-skeleton";
import {
  runMcpTool,
  toolRunKey,
  useMcpPanel,
} from "@/lib/client/mcp-panel";
import type { McpToolInfo } from "@/lib/client/mcp-io";
import { MainViewPrimaryButton } from "@/components/main-view/MainViewButtons";

const EDITOR_HEIGHT = 160;

const errorTextStyle = {
  fontSize: 12,
  color: "var(--error)",
} as const;

const mutedTextStyle = {
  fontSize: 12,
  color: "var(--text-muted)",
} as const;

export function McpToolTestPanel({ serverId, tool }: { serverId: string; tool: McpToolInfo }) {
  const { t } = useI18n();
  const { isDark } = useTheme();
  const { monaco, loading, error } = useMonacoLoader();
  const state = useMcpPanel();
  const run = state.view.toolRuns[toolRunKey(serverId, tool.name)];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const [runKey, setRunKey] = useState(0);

  useEffect(() => {
    setRunKey((k) => k + 1);
  }, [tool.name]);

  useEffect(() => {
    if (!monaco || !containerRef.current) return;
    editorRef.current?.dispose();
    modelRef.current?.dispose();
    const model = monaco.editor.createModel(toolArgsSkeleton(tool.inputSchema), "json");
    modelRef.current = model;
    const editor = monaco.editor.create(containerRef.current, {
      model,
      theme: isDark ? PI_WORK_DARK_THEME_NAME : "vs",
      minimap: { enabled: false },
      fontSize: 12,
      fontFamily: "var(--font-mono-stack)",
      lineNumbers: "off",
      scrollBeyondLastLine: false,
      automaticLayout: true,
      renderWhitespace: "none",
      contextmenu: false,
    });
    editorRef.current = editor;
    return () => {
      editor.dispose();
      model.dispose();
      editorRef.current = null;
      modelRef.current = null;
    };
  }, [monaco, tool.inputSchema, runKey, isDark]);

  const runTool = () => {
    const argsText = editorRef.current?.getValue() ?? toolArgsSkeleton(tool.inputSchema);
    void runMcpTool(serverId, tool.name, argsText);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "4px 0 8px 8px" }}>
      <div
        ref={containerRef}
        style={{
          height: EDITOR_HEIGHT,
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          overflow: "hidden",
          background: "var(--bg)",
        }}
      />
      {loading && <span style={mutedTextStyle}>{t("Loading editor...")}</span>}
      {error !== null && (
        <span style={errorTextStyle}>{t("Editor failed to load")}</span>
      )}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <MainViewPrimaryButton onClick={runTool} disabled={run?.running === true}>
          {run?.running ? t("Running...") : t("Run")}
        </MainViewPrimaryButton>
      </div>
      {run?.error != null && (
        <span role="alert" style={{ ...errorTextStyle, whiteSpace: "pre-wrap" }}>
          {run.error}
        </span>
      )}
      {run?.result !== null && (
        <pre
          style={{
            margin: 0,
            padding: 8,
            fontSize: 12,
            fontFamily: "var(--mono)",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            background: "var(--bg-panel)",
            borderRadius: "var(--radius-sm)",
            maxHeight: 240,
            overflowY: "auto",
          }}
        >
          {run.result}
        </pre>
      )}
    </div>
  );
}
