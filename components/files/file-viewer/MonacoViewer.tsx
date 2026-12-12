"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import { useI18n } from "@/hooks/useI18n";
import { useTheme } from "@/hooks/useTheme";
import { useMonacoLoader } from "@/hooks/useMonacoLoader";
import { PI_WORK_DARK_THEME_NAME } from "@/lib/client/monaco-theme";
import { getFileName } from "@/lib/shared/file-paths";
import { useFileAccess } from "@/components/files/FileAccessProvider";
import { getFileLanguage } from "@/lib/shared/monaco-language-map";
import { planDiffDecorations } from "@/lib/shared/diff-decoration-plan";
import { Tooltip } from "@/components/ui/Tooltip";
import { formatSize, toggleBtnStyle, type FileViewerProps } from "./utils";

const FILE_SIZE_WARN_BYTES = 5 * 1024 * 1024;
const FILE_SIZE_DEGRADE_BYTES = 50 * 1024 * 1024;
const DIFF_PAINT_DEBOUNCE_MS = 200;
const DIFF_ZONE_TEXT_INSET_PX = 8;

type SaveState = "idle" | "saving" | "saved" | "error";

export interface MonacoViewerHandle {
  save: () => Promise<boolean>;
}

export const MonacoViewer = forwardRef<MonacoViewerHandle, FileViewerProps>(function MonacoViewer(
  { filePath, cwd, rightPanelState = "normal", initialEditMode = false, line, revealKey },
  ref,
) {
  const { isDark } = useTheme();
  const { t } = useI18n();
  const access = useFileAccess();
  const locked = access.readOnly;
  const fileName = getFileName(filePath);
  const langInfo = useMemo(() => getFileLanguage(filePath), [filePath]);

  const { monaco, loading: monacoLoading, error: monacoError, retry: retryMonaco } = useMonacoLoader();

  const [loaded, setLoaded] = useState<{ path: string; text: string } | null>(null);
  const content = loaded !== null && loaded.path === filePath ? loaded.text : null;
  const [size, setSize] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [editMode, setEditMode] = useState(!access.readOnly && initialEditMode);
  const [wrapLines, setWrapLines] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveErrorMsg, setSaveErrorMsg] = useState<string | null>(null);
  const [lineCount, setLineCount] = useState<number>(0);

  const [largeWarned, setLargeWarned] = useState(false);
  const [degraded, setDegraded] = useState(false);

  const minimapEnabled = rightPanelState === "expanded" && !degraded;

  const editModeRef = useRef(editMode);
  const degradedRef = useRef(degraded);
  const saveStateRef = useRef(saveState);
  const lockedRef = useRef(locked);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

  useEffect(() => {
    degradedRef.current = degraded;
  }, [degraded]);

  useEffect(() => {
    saveStateRef.current = saveState;
  }, [saveState]);

  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sourceEditorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelRef = useRef<Monaco.editor.ITextModel | null>(null);
  const baselineRef = useRef<string | null>(null);
  const headTextRef = useRef<string | null>(null);
  const decorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const viewZoneIdsRef = useRef<string[]>([]);
  const diffPaintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recentlySavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    sourceEditorRef.current?.dispose();
    sourceEditorRef.current = null;
    modelRef.current?.dispose();
    modelRef.current = null;
    if (recentlySavedTimerRef.current) {
      clearTimeout(recentlySavedTimerRef.current);
      recentlySavedTimerRef.current = null;
    }

    setLoading(true);
    setError(null);
    setLoaded(null);
    setSize(0);
    setLineCount(0);
    setEditMode(!locked && initialEditMode);
    setWrapLines(false);
    setDirty(false);
    setSaveState("idle");
    setSaveErrorMsg(null);
    setLargeWarned(false);
    setDegraded(false);
    headTextRef.current = null;
    if (diffPaintTimerRef.current) {
      clearTimeout(diffPaintTimerRef.current);
      diffPaintTimerRef.current = null;
    }
    setReloadKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  useEffect(() => {
    if (loading === false && error === null && content !== null) return;
    setLoading(true);
    setError(null);
    access
      .readText(filePath)
      .then((d) => {
        setLoaded({ path: filePath, text: d.content });
        setSize(d.size);
        setLoading(false);
        const lc = d.content.length === 0 ? 0 : d.content.split("\n").length;
        setLineCount(lc);
        if (d.size > FILE_SIZE_DEGRADE_BYTES) {
          setDegraded(true);
          setEditMode(false);
        } else if (d.size > FILE_SIZE_WARN_BYTES && !largeWarned) {
          setLargeWarned(true);
        }
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, reloadKey, access]);

  const clearDiffDecorations = useCallback(() => {
    const editor = sourceEditorRef.current;
    decorationsRef.current?.clear();
    decorationsRef.current = null;
    const ids = viewZoneIdsRef.current;
    viewZoneIdsRef.current = [];
    if (!editor || ids.length === 0) return;
    editor.changeViewZones((accessor) => {
      for (const id of ids) accessor.removeZone(id);
    });
  }, []);

  const paintDiffDecorations = useCallback(() => {
    const editor = sourceEditorRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !monaco) return;
    clearDiffDecorations();
    try {
      const plan = planDiffDecorations(headTextRef.current, model.getValue());
      if (plan.addLineNumbers.length === 0 && plan.deletionZones.length === 0) return;

      const computed = getComputedStyle(editor.getDomNode() ?? document.documentElement);
      const addColor = computed.getPropertyValue("--diff-add-text").trim();
      const delColor = computed.getPropertyValue("--diff-del-text").trim();

      const decorations: Monaco.editor.IModelDeltaDecoration[] = plan.addLineNumbers.map((lineNumber) => ({
        range: new monaco.Range(lineNumber, 1, lineNumber, 1),
        options: {
          isWholeLine: true,
          className: "pi-diff-line-add",
          linesDecorationsClassName: "pi-diff-gutter-add",
          overviewRuler: { color: addColor, position: monaco.editor.OverviewRulerLane.Left },
        },
      }));

      for (const zone of plan.deletionZones) {
        const anchor = zone.gutterLine;
        decorations.push({
          range: new monaco.Range(anchor, 1, anchor, 1),
          options: {
            linesDecorationsClassName: "pi-diff-gutter-del",
            overviewRuler: { color: delColor, position: monaco.editor.OverviewRulerLane.Left },
          },
        });
      }

      decorationsRef.current = editor.createDecorationsCollection(decorations);

      const lineHeight = editor.getOption(monaco.editor.EditorOption.lineHeight);
      const fontSize = editor.getOption(monaco.editor.EditorOption.fontSize);
      const textLeft = editor.getLayoutInfo().contentLeft + DIFF_ZONE_TEXT_INSET_PX;
      editor.changeViewZones((accessor) => {
        for (const zone of plan.deletionZones) {
          const node = document.createElement("div");
          node.className = "pi-diff-zone";
          node.style.fontSize = `${fontSize}px`;
          node.style.lineHeight = `${lineHeight}px`;
          node.style.paddingLeft = `${textLeft}px`;
          for (const text of zone.lines) {
            const row = document.createElement("div");
            row.className = "pi-diff-zone-line";
            row.textContent = text;
            node.appendChild(row);
          }
          viewZoneIdsRef.current.push(
            accessor.addZone({
              afterLineNumber: zone.afterLineNumber,
              heightInLines: zone.lines.length,
              domNode: node,
            }),
          );
        }
      });
    } catch {
      clearDiffDecorations();
    }
  }, [monaco, clearDiffDecorations]);

  function scheduleDiffPaint() {
    if (diffPaintTimerRef.current) clearTimeout(diffPaintTimerRef.current);
    diffPaintTimerRef.current = setTimeout(() => {
      diffPaintTimerRef.current = null;
      paintDiffDecorations();
    }, DIFF_PAINT_DEBOUNCE_MS);
  }

  useEffect(() => {
    if (!monaco || !containerRef.current) return;

    sourceEditorRef.current?.dispose();
    sourceEditorRef.current = null;
    if (modelRef.current) modelRef.current.dispose();
    modelRef.current = null;

    if (content === null) return;

    const lang = langInfo.id === "text" ? "plaintext" : langInfo.id;
    const uri = monaco.Uri.parse(`file://${encodeURIComponent(filePath)}?v=${Date.now()}`);
    modelRef.current = monaco.editor.createModel(content, lang, uri);
    baselineRef.current = content;
    setDirty(false);

    const container = containerRef.current;
    const editor = monaco.editor.create(container, {
      theme: isDark ? PI_WORK_DARK_THEME_NAME : "vs",
      readOnly: !editMode || degraded || locked,
      minimap: { enabled: minimapEnabled, scale: 1 },
      wordWrap: wrapLines ? "on" : "off",
      fontSize: 13,
      fontFamily: "var(--font-mono-stack)",
      lineNumbers: "on",
      scrollBeyondLastLine: false,
      automaticLayout: true,
      renderWhitespace: "none",
      tabSize: 4,
      contextmenu: false,
    });
    sourceEditorRef.current = editor;
    editor.setModel(modelRef.current);
    bindEditorEvents(editor);
    decorationsRef.current = null;
    viewZoneIdsRef.current = [];
    paintDiffDecorations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monaco, filePath, langInfo.id, content]);

  useEffect(() => {
    if (!sourceEditorRef.current) return;
    sourceEditorRef.current.updateOptions({
      theme: isDark ? PI_WORK_DARK_THEME_NAME : "vs",
      readOnly: !editMode || degraded || locked,
      minimap: { enabled: minimapEnabled, scale: 1 },
      wordWrap: wrapLines ? "on" : "off",
    });
  }, [editMode, isDark, wrapLines, degraded, minimapEnabled, locked]);

  useEffect(() => {
    paintDiffDecorations();
  }, [isDark, paintDiffDecorations]);

  useEffect(() => {
    let cancelled = false;
    void access
      .readHeadText(cwd ?? null, filePath)
      .then((text) => {
        if (cancelled) return;
        headTextRef.current = text;
        paintDiffDecorations();
      })
      .catch(() => {
        if (cancelled) return;
        headTextRef.current = null;
        paintDiffDecorations();
      });
    return () => {
      cancelled = true;
    };
  }, [access, cwd, filePath, reloadKey, paintDiffDecorations]);

  useEffect(() => {
    const editor = sourceEditorRef.current;
    const model = editor?.getModel();
    if (!editor || !model || !monaco || line === undefined) return;
    const lineNumber = Math.min(Math.max(1, Math.floor(line)), model.getLineCount());
    editor.revealLineInCenter(lineNumber);
    editor.setPosition({ lineNumber, column: 1 });
  }, [line, revealKey, content, monaco, editMode, wrapLines, degraded]);

  useEffect(() => {
    return () => {
      clearDiffDecorations();
      sourceEditorRef.current?.dispose();
      modelRef.current?.dispose();
      if (recentlySavedTimerRef.current) {
        clearTimeout(recentlySavedTimerRef.current);
      }
      if (diffPaintTimerRef.current) {
        clearTimeout(diffPaintTimerRef.current);
      }
    };
  }, [clearDiffDecorations]);

  function bindEditorEvents(editor: Monaco.editor.IStandaloneCodeEditor) {
    if (!monaco) return;
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      if (!editModeRef.current) return;
      void save();
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE, () => {
      if (degradedRef.current || lockedRef.current) return;
      setEditMode((v) => !v);
    });
    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.KeyZ, () => {
      setWrapLines((v) => !v);
    });

    editor.onDidChangeModelContent(() => {
      const current = editor.getValue();
      const isDirty = current !== (baselineRef.current ?? "");
      setDirty(isDirty);
      if (isDirty && saveStateRef.current === "saved") setSaveState("idle");
      scheduleDiffPaint();
    });
  }

  const save = useCallback(async (): Promise<boolean> => {
    if (!monaco || !sourceEditorRef.current || !modelRef.current) return false;
    const value = modelRef.current.getValue();
    if (value === (baselineRef.current ?? "")) return true;
    setSaveState("saving");
    setSaveErrorMsg(null);
    try {
      await access.writeText(filePath, value);
      setSaveState("saved");
      baselineRef.current = value;
      setDirty(false);
      paintDiffDecorations();
      if (recentlySavedTimerRef.current) clearTimeout(recentlySavedTimerRef.current);
      recentlySavedTimerRef.current = setTimeout(() => {
        setSaveState("idle");
      }, 1500);
      return true;
    } catch (e: unknown) {
      setSaveState("error");
      setSaveErrorMsg(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, [monaco, filePath, access, paintDiffDecorations]);

  useImperativeHandle(ref, () => ({ save }), [save]);

  if (monacoLoading || (loading && !content)) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-muted)",
          fontSize: 13,
        }}
      >
        {monacoLoading ? t("Loading editor...") : t("Loading...")}
      </div>
    );
  }

  if (monacoError) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--error)",
          fontSize: 13,
          gap: 12,
          padding: 24,
          textAlign: "center",
        }}
      >
        <div>{t("Editor failed to load")}</div>
        <div style={{ color: "var(--text-muted)", fontSize: 11 }}>{monacoError.message}</div>
        <button
          onClick={retryMonaco}
          style={{
            padding: "4px 12px",
            background: "var(--bg-hover)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            color: "var(--text)",
            cursor: "pointer",
            fontSize: 12,
          }}
        >
          {t("Retry")}
        </button>
      </div>
    );
  }

  if (error) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--error)",
          fontSize: 13,
        }}
      >
        {error}
      </div>
    );
  }

  if (content === null || !monaco) return null;

  const showSave = dirty || saveState !== "idle";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "4px 16px",
          borderBottom: "1px solid var(--border)",
          fontSize: 11,
          color: "var(--text-dim)",
          background: "var(--bg)",
          flexShrink: 0,
        }}
      >
        <span style={{ fontWeight: 600 }}>{fileName}</span>
        <span
          style={{
            padding: "1px 6px",
            background: "var(--bg-panel)",
            borderRadius: "var(--radius-xs)",
            fontSize: 10,
          }}
        >
          {langInfo.label}
        </span>
        <span>
          {lineCount} {t("lines")}
        </span>
        <span>{formatSize(size)}</span>

        {dirty && (
          <Tooltip content={t("Unsaved changes")}>
            <span style={{ color: "var(--error)", fontSize: 14 }}>●</span>
          </Tooltip>
        )}

        {!degraded && !locked && (
          <Tooltip content={`${t("Edit file")} (Ctrl+E)`}>
            <button onClick={() => setEditMode((v) => !v)} style={toggleBtnStyle(editMode)}>
              {editMode ? t("Editing") : t("Read-only")}
            </button>
          </Tooltip>
        )}

        {showSave && editMode && !locked && <SaveButton state={saveState} error={saveErrorMsg} onClick={save} />}

        <Tooltip content={wrapLines ? t("Disable word wrap") : t("Enable word wrap")}>
          <button onClick={() => setWrapLines((v) => !v)} style={toggleBtnStyle(wrapLines)}>
            {t("wrap")}
          </button>
        </Tooltip>

        {(degraded || locked) && (
          <span style={{ color: "var(--warning)", fontSize: 10 }}>
            {degraded ? t("File opened read-only because it is very large") : t("Read-only")}
          </span>
        )}
      </div>

      <div
        ref={containerRef}
        key={filePath}
        style={{
          flex: 1,
          overflow: "hidden",
          background: "var(--bg)",
          position: "relative",
        }}
      />
    </div>
  );
});

function SaveButton({ state, error, onClick }: { state: SaveState; error: string | null; onClick: () => void }) {
  const { t } = useI18n();
  const baseStyle: React.CSSProperties = {
    padding: "2px 10px",
    fontSize: 11,
    border: "1px solid var(--border)",
    borderRadius: "var(--radius-sm)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontWeight: 600,
  };
  if (state === "saving") {
    return (
      <button style={{ ...baseStyle, background: "var(--bg-hover)", color: "var(--text-muted)" }} disabled>
        <span
          style={{
            width: 8,
            height: 8,
            borderRadius: "var(--radius-circle)",
            border: "1.5px solid var(--text-muted)",
            borderTopColor: "transparent",
            animation: "pi-spin 0.8s linear infinite",
          }}
        />
        {t("Saving...")}
      </button>
    );
  }
  if (state === "saved") {
    return (
      <button
        style={{ ...baseStyle, background: "var(--success)", color: "white", borderColor: "var(--success)" }}
        disabled
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
          <polyline points="5 12 10 17 19 8" />
        </svg>
        {t("Saved")}
      </button>
    );
  }
  if (state === "error") {
    return (
      <Tooltip content={error ?? t("Save failed")}>
        <button
          onClick={onClick}
          style={{ ...baseStyle, background: "var(--error)", color: "white", borderColor: "var(--error)" }}
        >
          {t("Save failed")}
        </button>
      </Tooltip>
    );
  }
  return (
    <button onClick={onClick} style={{ ...baseStyle, background: "var(--bg-selected)", color: "var(--text)" }}>
      {t("Save")} (Ctrl+S)
    </button>
  );
}
