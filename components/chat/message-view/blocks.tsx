"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { useI18n } from "@/hooks/useI18n";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";
import { describeToolCall } from "@/lib/shared/tool-call-display";
import type { AskUserQuestionsQuestionView, DiffLine, ToolCallStatus, ToolCallView, ToolIconName, ToolPanel, WaitCommandJobView } from "@/lib/shared/tool-call-display";
import { waitCommandStatusText, type BackgroundCommandStatus } from "@/lib/shared/wait-command-tool-types";
import { extractToolResultContent, imageContentSrc } from "@/lib/shared/message-content";
import { Brain, Check, LoaderCircle } from "lucide-react";
import { useImageLightbox } from "@/hooks/useImageLightbox";
import { codeTheme } from "@/lib/client/code-theme";
import { highlightDiffLines, highlightLines } from "@/components/renderers/CodeTokens";
import { fileLanguage } from "@/lib/shared/skill-files";
import { closeOpenFence } from "@/lib/client/streaming-markdown";
import { hardenSoftBreaks } from "@/lib/client/markdown-breaks";
import { SmartImage } from "@/components/ui/SmartImage";
import { Tooltip } from "@/components/ui/Tooltip";
import { MARKDOWN_COMPONENTS, highlightTextAsHtml } from "./utils";
import { TOOL_ICON_MAP } from "./tool-icons";
import { ToolCodePanel } from "./ToolCodePanel";
import { ToolCallSummary } from "./ToolCallSummary";
import { MarkdownRuntimeProvider, useCollapseNonce, type MarkdownRuntime } from "./context";
import type { AssistantContentBlock, ImageContent, TextContent, ToolCallContent, ThinkingContent, ToolResultMessage } from "@/lib/shared/types";

export function BlockView({ block, toolResults, isStreaming, isLast, keywords, isSearchMatch, onImageClick, cwd }: { block: AssistantContentBlock; toolResults?: Map<string, ToolResultMessage>; isStreaming?: boolean; isLast?: boolean; keywords?: string[]; isSearchMatch?: boolean; onImageClick?: (src: string) => void; cwd?: string | null }) {
  if (block.type === "text") {
    return <TextBlock block={block as TextContent} keywords={keywords} isSearchMatch={isSearchMatch} isStreaming={isStreaming} onImageClick={onImageClick} cwd={cwd} />;
  }
  if (block.type === "thinking") {
    return <ThinkingBlock block={block as ThinkingContent} keywords={keywords} isSearchMatch={isSearchMatch} isStreaming={isLast && isStreaming} onImageClick={onImageClick} cwd={cwd} />;
  }
  if (block.type === "image") {
    return <ImageBlock block={block as ImageContent} onImageClick={onImageClick} />;
  }
  if (block.type === "toolCall") {
    const tc = block as ToolCallContent;
    const result = toolResults?.get(tc.toolCallId);
    return <ToolCallBlock block={tc} result={result} cwd={cwd} />;
  }
  return null;
}

function ImageBlock({ block, onImageClick }: { block: ImageContent; onImageClick?: (src: string) => void }) {
  const { t } = useI18n();
  const src = imageContentSrc(block);
  if (!src) return null;
  return (
    <Tooltip content={t("Click to expand")}>
      <span
        onClick={onImageClick ? () => onImageClick(src) : undefined}
        style={{ display: "inline-flex", cursor: onImageClick ? "zoom-in" : "default" }}
      >
        <SmartImage
          src={src}
          alt=""
          style={{ maxWidth: 240, maxHeight: 240, borderRadius: "var(--radius-sm)", objectFit: "contain", display: "block", border: "1px solid var(--border)" }}
        />
      </span>
    </Tooltip>
  );
}

function useMarkdownRuntimeValue(isStreaming?: boolean, onImageClick?: (src: string) => void, baseDir?: string | null): MarkdownRuntime {
  return useMemo(() => ({ isStreaming, onImageClick, baseDir }), [isStreaming, onImageClick, baseDir]);
}

function TextBlock({ block, keywords, isSearchMatch, isStreaming, onImageClick, cwd }: { block: TextContent; keywords?: string[]; isSearchMatch?: boolean; isStreaming?: boolean; onImageClick?: (src: string) => void; cwd?: string | null }) {
  const text = highlightTextAsHtml(block.text, keywords, isSearchMatch);
  const source = isStreaming ? closeOpenFence(text) : text;
  const runtime = useMarkdownRuntimeValue(isStreaming, onImageClick, cwd);

  return (
    <MarkdownRuntimeProvider value={runtime}>
      <div className="markdown-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
          {source}
        </ReactMarkdown>
      </div>
    </MarkdownRuntimeProvider>
  );
}

function ThinkingBlock({ block, keywords, isSearchMatch, isStreaming, onImageClick, cwd }: { block: ThinkingContent; keywords?: string[]; isSearchMatch?: boolean; isStreaming?: boolean; onImageClick?: (src: string) => void; cwd?: string | null }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const userExpandedRef = useRef(false);
  const previousSearchMatchRef = useRef(isSearchMatch);
  useEffect(() => {
    if (previousSearchMatchRef.current && !isSearchMatch && !userExpandedRef.current) {
      setExpanded(false);
    }
    previousSearchMatchRef.current = isSearchMatch;
  }, [isSearchMatch]);
  const collapseNonce = useCollapseNonce();
  useEffect(() => {
    if (collapseNonce > 0) setExpanded(false);
  }, [collapseNonce]);
  const toggle = () => {
    setExpanded((current) => {
      const next = !current;
      if (next) userExpandedRef.current = true;
      return next;
    });
  };
  const thinkingPreview = useMemo(() => block.thinking.replace(/\s+/g, " ").trim(), [block.thinking]);
  const runtime = useMarkdownRuntimeValue(isStreaming, onImageClick, cwd);
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) return;
    toggle();
  };
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const text = highlightTextAsHtml(block.thinking, keywords, isSearchMatch);
  const source = isStreaming ? closeOpenFence(text) : text;

  const flowing = Boolean(isStreaming) && !expanded;
  const streamingLine = useMemo(() => {
    const newline = block.thinking.lastIndexOf("\n");
    const tail = newline === -1 ? block.thinking : block.thinking.slice(newline + 1);
    return tail.trim();
  }, [block.thinking]);

  return (
    <div
      style={{
        height: contentHeight ?? "auto",
        overflow: "hidden",
        transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
      }}
    >
      <div ref={contentRef} style={{ overflow: "hidden" }}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={expanded}
          className="tool-row thinking-header"
          onClick={handleClick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle();
            }
          }}
          style={TOOL_ROW_STYLE}
        >
          <Brain size={13} aria-hidden style={{ flexShrink: 0, color: "var(--text-dim)" }} />
          <span style={{ flexShrink: 0, fontWeight: 500 }}>
            {t("Thinking")}
          </span>
          {!expanded && (
            <span className="thinking-collapsed" data-follow-end={flowing || undefined}>
              <span className="thinking-collapsed-inner">
                {flowing ? streamingLine : thinkingPreview}
              </span>
            </span>
          )}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--text-dim)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, transform: expanded ? "rotate(180deg)" : "none", transition: "transform var(--dur-base)" }}>
            <polyline points="2 3.5 5 6.5 8 3.5" />
          </svg>
        </div>
        {expanded && (
          <MarkdownRuntimeProvider value={runtime}>
            <div className="thinking-expanded markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                {source}
              </ReactMarkdown>
            </div>
          </MarkdownRuntimeProvider>
        )}
      </div>
    </div>
  );
}

function ToolCallBlock({ block, result, cwd }: { block: ToolCallContent; result?: ToolResultMessage; cwd?: string | null }) {
  const { t } = useI18n();
  const view = useMemo(() => describeToolCall(block, result, { cwd, t }), [block, result, cwd, t]);
  const [expanded, setExpanded] = useState(() => view.expandedByDefault);
  const collapseNonce = useCollapseNonce();
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();

  const resultImages = extractToolResultContent(result).images;
  const imageCount = resultImages.length;

  const previousCollapseNonceRef = useRef(collapseNonce);
  const previousImageCountRef = useRef(0);

  useEffect(() => {
    if (collapseNonce === previousCollapseNonceRef.current) return;
    previousCollapseNonceRef.current = collapseNonce;
    setExpanded(false);
  }, [collapseNonce]);

  useEffect(() => {
    const imagesAppeared = imageCount > previousImageCountRef.current;
    previousImageCountRef.current = imageCount;
    if (!imagesAppeared) return;
    setExpanded(true);
  }, [imageCount]);

  const toggle = () => setExpanded((value) => !value);
  const handleRowClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) return;
    toggle();
  };

  return (
    <div style={{ padding: "1px 0" }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        className="tool-row"
        onClick={handleRowClick}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle();
          }
        }}
        style={TOOL_ROW_STYLE}
      >
        <ToolRowIcon icon={view.icon} status={view.status} />
        <span style={{ flexShrink: 0, fontWeight: 500, color: view.status === "error" ? "var(--error)" : "inherit" }}>
          {view.label}
        </span>
        <ToolCallSummary text={view.summary} overflow={view.summaryOverflow} title={view.summaryTitle ?? undefined} />
        {view.diffStats && (
          <span style={{ flexShrink: 0, fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-dim)" }}>
            <span>+{view.diffStats.additions}</span>
            {view.diffStats.deletions > 0 && <span style={{ marginLeft: 3 }}>-{view.diffStats.deletions}</span>}
          </span>
        )}
        {view.duration && (
          <span style={{ flexShrink: 0, fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--text-dim)" }}>
            {view.duration}
          </span>
        )}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="var(--text-dim)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, transform: expanded ? "rotate(180deg)" : "none", transition: "transform var(--dur-base)" }}>
          <polyline points="2 3.5 5 6.5 8 3.5" />
        </svg>
      </div>
      <div style={{ height: contentHeight ?? "auto", overflow: "hidden", transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none" }}>
        <div ref={contentRef} style={{ overflow: "hidden" }}>
          {expanded && <ToolCallPanelContent view={view} images={resultImages} />}
        </div>
      </div>
    </div>
  );
}

function ToolCallPanelContent({ view, images }: { view: ToolCallView; images: ImageContent[] }) {
  const { panel } = view;
  switch (panel.kind) {
    case "shell":
      return <ShellToolCallContent panel={panel} copyText={view.copyText} status={view.status} images={images} />;
    case "diff":
      return <DiffToolCallContent panel={panel} copyText={view.copyText} images={images} />;
    case "text":
      return <TextToolCallContent panel={panel} status={view.status} copyText={view.copyText} images={images} />;
    case "subagent":
      return <SubagentToolCallContent panel={panel} status={view.status} copyText={view.copyText} images={images} />;
    case "questions":
      return <AskUserQuestionsToolCallContent panel={panel} copyText={view.copyText} images={images} />;
    case "wait-command":
      return <WaitCommandToolCallContent panel={panel} status={view.status} copyText={view.copyText} images={images} />;
    case "json":
      return <JsonToolCallContent label={view.label} status={view.status} panel={panel} copyText={view.copyText} images={images} />;
    default: {
      const exhaustive: never = panel;
      return exhaustive;
    }
  }
}

function ToolRowIcon({ icon, status }: { icon: ToolIconName | null; status: ToolCallStatus }) {
  if (!icon) return <span aria-hidden style={{ width: 13, flexShrink: 0 }} />;
  if (status === "running") {
    return <LoaderCircle size={13} aria-hidden className="tool-row-icon-spin" style={{ flexShrink: 0, color: "var(--text-dim)" }} />;
  }
  const Icon = TOOL_ICON_MAP[icon];
  return <Icon size={13} aria-hidden style={{ flexShrink: 0, color: status === "error" ? "var(--error)" : "var(--text-dim)" }} />;
}

const TOOL_ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 7,
  padding: "4px 8px",
  cursor: "pointer",
  fontFamily: "var(--font-sans)",
  fontSize: 12,
  color: "var(--text-muted)",
  minWidth: 0,
};

type DiffPanel = Extract<ToolPanel, { kind: "diff" }>;

const DIFF_LINE_SIGN: Record<DiffLine["kind"], string> = {
  added: "+",
  removed: "-",
};

const DIFF_LINE_STYLE: Record<DiffLine["kind"], React.CSSProperties> = {
  added: { background: "var(--diff-add-bg)" },
  removed: { background: "var(--diff-del-bg)" },
};

const DIFF_SIGN_STYLE: Record<DiffLine["kind"], React.CSSProperties> = {
  added: { color: "var(--diff-add-text)" },
  removed: { color: "var(--diff-del-text)" },
};

function DiffToolCallContent({ panel, copyText, images }: {
  panel: DiffPanel;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const highlighted = useMemo(
    () => highlightDiffLines(
      panel.lines.map((line) => line.text),
      panel.lines.map((line) => (line.kind === "added" ? "add" : "del")),
      fileLanguage(panel.path),
    ),
    [panel.lines, panel.path],
  );
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <span
          title={panel.path || undefined}
          style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1 }}
        >
          {panel.path}
        </span>
      }
    >
      {panel.lines.length > 0 ? (
        <div data-scroll-inset className="no-scrollbar" style={{ overflowX: "auto", fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.5 }}>
          <div style={{ display: "inline-block", minWidth: "100%" }}>
            {panel.lines.map((line, index) => (
              <div
                key={`${line.kind}-${index}`}
                style={{ display: "flex", width: "100%", padding: "1px 10px", whiteSpace: "pre", ...DIFF_LINE_STYLE[line.kind] }}
              >
                <span style={{ width: 16, flexShrink: 0, userSelect: "none", ...DIFF_SIGN_STYLE[line.kind] }}>{DIFF_LINE_SIGN[line.kind]}</span>
                <span>{highlighted[index]?.length ? highlighted[index] : line.text || " "}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={PANEL_EMPTY_STYLE}>
          {t("Empty")}
        </div>
      )}
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

type ShellPanel = Extract<ToolPanel, { kind: "shell" }>;

const SHELL_STATUS_COLOR: Record<ToolCallStatus, string> = {
  running: "var(--warning)",
  error: "var(--error)",
  success: "var(--success)",
};

const STATUS_DOT_STYLE: React.CSSProperties = {
  width: 6,
  height: 6,
  marginTop: 6,
  borderRadius: "var(--radius-pill)",
  flexShrink: 0,
};

const SHELL_OUTPUT_PREVIEW_HEIGHT = 300;

function ShellToolCallContent({ panel, copyText, status, images }: {
  panel: ShellPanel;
  copyText: string;
  status: ToolCallStatus;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const [outputExpanded, setOutputExpanded] = useState(false);
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const outputClipped = contentHeight !== null && contentHeight > SHELL_OUTPUT_PREVIEW_HEIGHT;
  const outputHeight = contentHeight === null
    ? "auto"
    : outputExpanded
      ? contentHeight
      : Math.min(contentHeight, SHELL_OUTPUT_PREVIEW_HEIGHT);
  const commandLines = useMemo(
    () => highlightLines(panel.command.split("\n"), panel.language),
    [panel.command, panel.language],
  );
  const bodyStyle: React.CSSProperties = {
    margin: 0,
    padding: "8px 10px",
    background: "var(--bg)",
    fontSize: 12,
    lineHeight: 1.5,
    border: "none",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    overflowX: "hidden",
  };
  const codeTagStyle: React.CSSProperties = {
    background: "var(--bg)",
    fontFamily: "inherit",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    border: "none",
  };
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <>
          <span
            aria-hidden
            style={{ ...STATUS_DOT_STYLE, background: SHELL_STATUS_COLOR[status] }}
          />
          {(panel.cwdName !== "" || panel.timeout !== null || panel.jobId !== null) && (
            <span style={{ display: "flex", flexDirection: "column", flexShrink: 0, minWidth: 0, color: "var(--text-dim)" }}>
              {panel.cwdName && (
                <span style={PANEL_HEADER_TEXT_STYLE}>{panel.cwdName}</span>
              )}
              {panel.timeout !== null && (
                <span style={PANEL_HEADER_TEXT_STYLE}>
                  {t("(timeout: {seconds})", { seconds: panel.timeout })}
                </span>
              )}
              {panel.jobId !== null && (
                <span style={PANEL_HEADER_TEXT_STYLE}>
                  {t("Background job {jobId}", { jobId: panel.jobId })}
                </span>
              )}
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {commandLines.map((nodes, index) => (
              <span key={index} style={{ display: "block" }}>
                {nodes.length > 0 ? nodes : "\u00a0"}
              </span>
            ))}
          </span>
        </>
      }
    >
      {panel.output !== null && (
        <div className="shell-output">
          <div
            className="shell-output__clip"
            style={{
              height: outputHeight,
              transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
            }}
          >
            <div ref={contentRef}>
              {panel.outputEmpty ? (
                <div style={{ ...bodyStyle, color: "var(--text-dim)", fontStyle: "italic", opacity: 0.6 }}>
                  {t("No output")}
                </div>
              ) : status === "error" ? (
                <div data-scroll-inset style={{ ...bodyStyle, color: "var(--error)", overflowX: "auto" }}>
                  {panel.output}
                </div>
              ) : (
                <div data-scroll-inset style={{ overflowX: "auto" }}>
                  <SyntaxHighlighter
                    language={panel.language}
                    style={codeTheme}
                    PreTag="pre"
                    customStyle={bodyStyle}
                    codeTagProps={{ style: codeTagStyle }}
                  >
                    {panel.output}
                  </SyntaxHighlighter>
                </div>
              )}
            </div>
          </div>
          {outputClipped && !outputExpanded && (
            <button
              type="button"
              className="shell-output__mask"
              aria-label={t("Expand")}
              onClick={() => setOutputExpanded(true)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          )}
        </div>
      )}
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

type WaitCommandPanel = Extract<ToolPanel, { kind: "wait-command" }>;

const WAIT_COMMAND_JOB_ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "baseline",
  gap: 8,
  padding: "2px 0",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  lineHeight: 1.5,
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

function waitCommandStateColor(state: BackgroundCommandStatus | null, exitCode: number | null): string {
  if (state === "running") return "var(--warning)";
  if (state === "exited") return exitCode === 0 ? "var(--success)" : "var(--error)";
  if (state === "cancelled") return "var(--error)";
  return "var(--text-dim)";
}

function waitCommandStateLabel(state: BackgroundCommandStatus | null, exitCode: number | null, t: Translate): string {
  return state === null ? "" : waitCommandStatusText(state, exitCode, t);
}

function waitCommandHeaderStatus(
  panel: { state: BackgroundCommandStatus | null; exitCode: number | null; elapsed: string | null },
  t: Translate,
): string {
  const state = waitCommandStateLabel(panel.state, panel.exitCode, t);
  if (panel.elapsed === null) return state;
  return `${state} · ${t("ran {duration}", { duration: panel.elapsed })}`;
}

function WaitCommandJobRow({ job }: { job: WaitCommandJobView }) {
  const { t } = useI18n();
  return (
    <div style={WAIT_COMMAND_JOB_ROW_STYLE}>
      <span aria-hidden style={{ ...STATUS_DOT_STYLE, background: waitCommandStateColor(job.state, job.exitCode) }} />
      <span style={{ flexShrink: 0 }}>{job.jobId}</span>
      <span style={{ flexShrink: 0, color: "var(--text-dim)" }}>{waitCommandStateLabel(job.state, job.exitCode, t)}</span>
      <span style={{ flexShrink: 0, color: "var(--text-dim)" }}>{job.elapsed}</span>
      <span style={{ flex: 1, minWidth: 0, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {job.command}
      </span>
    </div>
  );
}

function WaitCommandToolCallContent({ panel, status, copyText, images }: {
  panel: WaitCommandPanel;
  status: ToolCallStatus;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const listLabel = panel.jobs.length === 0
    ? t("No background jobs")
    : t("{n} background jobs", { n: panel.jobs.length });
  return (
    <ToolCodePanel
      copyText={copyText}
      header={panel.jobId === null ? (
        <span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1, color: "var(--text-dim)" }}>{listLabel}</span>
      ) : (
        <>
          <span aria-hidden style={{ ...STATUS_DOT_STYLE, background: waitCommandStateColor(panel.state, panel.exitCode) }} />
          <span style={{ ...PANEL_HEADER_TEXT_STYLE, flexShrink: 0 }}>{panel.jobId}</span>
          <span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1, color: "var(--text-dim)" }}>
            {waitCommandHeaderStatus(panel, t)}
          </span>
        </>
      )}
    >
      {panel.jobs.length > 0 && (
        <div data-scroll-inset style={{ padding: "6px 10px" }}>
          {panel.jobs.map((job) => <WaitCommandJobRow key={job.jobId} job={job} />)}
        </div>
      )}
      <ToolPanelBody body={panel.output} bodyEmpty={panel.outputEmpty} status={status} />
      {panel.fullOutputPath !== null && (
        <div
          data-scroll-inset
          style={{ padding: "0 10px 8px", fontFamily: "var(--font-mono)", fontSize: 11, lineHeight: 1.5, color: "var(--text-dim)", wordBreak: "break-all" }}
        >
          {t("Full output: {path}", { path: panel.fullOutputPath })}
        </div>
      )}
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

const PANEL_HEADER_TEXT_STYLE: React.CSSProperties = {
  minWidth: 0,
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  lineHeight: 1.5,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const PANEL_BODY_STYLE: React.CSSProperties = {
  margin: 0,
  padding: "8px 10px",
  color: "var(--text-muted)",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
  lineHeight: 1.5,
  overflowX: "hidden",
  overflowY: "auto",
  maxHeight: 400,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

const PANEL_EMPTY_STYLE: React.CSSProperties = {
  ...PANEL_BODY_STYLE,
  color: "var(--text-dim)",
  fontStyle: "italic",
  opacity: 0.6,
};

type TextPanel = Extract<ToolPanel, { kind: "text" }>;

function ToolPanelBody({ body, bodyEmpty, status }: {
  body: string | null;
  bodyEmpty: boolean;
  status: ToolCallStatus;
}) {
  const { t } = useI18n();
  if (bodyEmpty) return <div style={PANEL_EMPTY_STYLE}>{t("No output")}</div>;
  if (!body) return null;
  return (
    <div data-scroll-inset style={{ ...PANEL_BODY_STYLE, ...(status === "error" ? { color: "var(--error)" } : null) }}>
      {body}
    </div>
  );
}

function TextToolCallContent({ panel, status, copyText, images }: {
  panel: TextPanel;
  status: ToolCallStatus;
  copyText: string;
  images: ImageContent[];
}) {
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <>
          {panel.headerLabel && (
            <span
              title={panel.headerTitle ?? undefined}
              style={{ ...PANEL_HEADER_TEXT_STYLE, flexShrink: 0, maxWidth: "60%" }}
            >
              {panel.headerLabel}
            </span>
          )}
          <span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1, color: "var(--text-dim)" }}>
            {panel.headerSub ?? ""}
          </span>
        </>
      }
    >
      <ToolPanelBody body={panel.body} bodyEmpty={panel.bodyEmpty} status={status} />
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

type SubagentPanel = Extract<ToolPanel, { kind: "subagent" }>;

const SUBAGENT_PROMPT_STYLE: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  maxHeight: 320,
  overflowY: "auto",
  overflowX: "hidden",
  fontSize: 12,
  lineHeight: 1.5,
};

const SUBAGENT_FACT_COLUMN_STYLE: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flexShrink: 0,
  maxWidth: "50%",
  minWidth: 0,
  color: "var(--text-dim)",
};

function SubagentToolCallContent({ panel, status, copyText, images }: {
  panel: SubagentPanel;
  status: ToolCallStatus;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const hasFacts = panel.headerLabel !== "" || panel.headerSub !== null || panel.timeout !== null;
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <>
          {hasFacts && (
            <span style={SUBAGENT_FACT_COLUMN_STYLE}>
              {panel.headerLabel !== "" && (
                <span title={panel.headerLabel} style={PANEL_HEADER_TEXT_STYLE}>{panel.headerLabel}</span>
              )}
              {panel.headerSub !== null && (
                <span title={panel.headerSub} style={PANEL_HEADER_TEXT_STYLE}>{panel.headerSub}</span>
              )}
              {panel.timeout !== null && (
                <span style={PANEL_HEADER_TEXT_STYLE}>{t("(timeout: {seconds})", { seconds: panel.timeout })}</span>
              )}
            </span>
          )}
          {panel.prompt !== null && (
            <div data-scroll-inset className="markdown-body" style={SUBAGENT_PROMPT_STYLE}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
                {hardenSoftBreaks(panel.prompt)}
              </ReactMarkdown>
            </div>
          )}
        </>
      }
    >
      <ToolPanelBody body={panel.body} bodyEmpty={panel.bodyEmpty} status={status} />
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

type QuestionsPanel = Extract<ToolPanel, { kind: "questions" }>;

const QUESTION_HEADER_CHIP_STYLE: React.CSSProperties = {
  flexShrink: 0,
  fontSize: 11,
  lineHeight: 1.6,
  color: "var(--text-dim)",
  background: "var(--bg-panel)",
  border: "1px solid var(--border-soft)",
  borderRadius: "var(--radius-pill)",
  padding: "0 7px",
};

const QUESTION_RECOMMENDED_STYLE: React.CSSProperties = {
  flexShrink: 0,
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.6,
  color: "var(--accent)",
  borderRadius: "var(--radius-pill)",
  padding: "0 6px",
};

const QUESTION_SUB_LINE_STYLE: React.CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.45,
};

function QuestionOptionRow({ label, description, reason, recommended, selected }: {
  label: string;
  description: string;
  reason: string | null;
  recommended: boolean;
  selected: boolean;
}) {
  const { t } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
        <span style={{ width: 12, flexShrink: 0, display: "inline-flex", color: "var(--accent)", opacity: selected ? 1 : 0 }}>
          <Check size={12} strokeWidth={3} aria-hidden />
        </span>
        <span style={{ fontSize: 12.5, color: selected ? "var(--text)" : "var(--text-muted)", fontWeight: selected ? 600 : 400 }}>
          {label}
        </span>
        {recommended && <span style={QUESTION_RECOMMENDED_STYLE}>{t("Recommended")}</span>}
      </div>
      {(description !== "" || reason !== null) && (
        <div style={{ display: "flex", flexDirection: "column", gap: 1, paddingLeft: 18 }}>
          {description !== "" && (
            <span style={{ ...QUESTION_SUB_LINE_STYLE, color: "var(--text-dim)" }}>{description}</span>
          )}
          {reason !== null && (
            <span style={{ ...QUESTION_SUB_LINE_STYLE, color: "var(--text-muted)", borderLeft: "2px solid var(--accent)", paddingLeft: 6 }}>
              {reason}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function QuestionRow({ question, first }: { question: AskUserQuestionsQuestionView; first: boolean }) {
  const { t } = useI18n();
  return (
    <div
      data-scroll-inset
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 5,
        padding: "8px 10px",
        borderTop: first ? "none" : "1px solid var(--border-soft)",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 7, minWidth: 0 }}>
        {question.header !== "" && <span style={QUESTION_HEADER_CHIP_STYLE}>{question.header}</span>}
        <span style={{ minWidth: 0, fontSize: 13, lineHeight: 1.5, color: "var(--text)" }}>{question.question}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {question.options.map((option, index) => (
          <QuestionOptionRow
            key={index}
            label={option.label}
            description={option.description}
            reason={option.reason}
            recommended={option.recommended}
            selected={option.selected}
          />
        ))}
        {question.otherAnswer !== null && (
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>
            <span style={{ width: 12, flexShrink: 0, display: "inline-flex", color: "var(--accent)" }}>
              <Check size={12} strokeWidth={3} aria-hidden />
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text)" }}>{t("Other")}</span>
            <span style={{ minWidth: 0, fontSize: 12.5, color: "var(--text-muted)" }}>{question.otherAnswer}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function AskUserQuestionsToolCallContent({ panel, copyText, images }: {
  panel: QuestionsPanel;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const count = panel.questions.length;
  const resultStyle: React.CSSProperties = { ...PANEL_BODY_STYLE, borderTop: "1px solid var(--border-soft)" };
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1 }}>
          {count === 1 ? t("One question") : t("{n} questions", { n: count })}
        </span>
      }
    >
      {panel.questions.map((question, index) => (
        <QuestionRow key={index} question={question} first={index === 0} />
      ))}
      {panel.note !== null && (
        <div data-scroll-inset style={{ ...resultStyle, color: "var(--text-muted)" }}>
          {panel.note}
        </div>
      )}
      {!panel.structured &&
        (panel.resultEmpty ? (
          <div style={{ ...resultStyle, ...PANEL_EMPTY_STYLE }}>{t("No output")}</div>
        ) : panel.result !== null ? (
          <div data-scroll-inset style={resultStyle}>{panel.result}</div>
        ) : null)}
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

type JsonPanel = Extract<ToolPanel, { kind: "json" }>;

function JsonToolCallContent({ label, status, panel, copyText, images }: {
  label: string;
  status: ToolCallStatus;
  panel: JsonPanel;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  return (
    <ToolCodePanel
      copyText={copyText}
      header={<span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1 }}>{label}</span>}
    >
      <div data-scroll-inset style={PANEL_BODY_STYLE}>
        {panel.body}
      </div>
      {(panel.resultEmpty || panel.result) && (
        <div
          data-scroll-inset
          style={{
            ...(panel.resultEmpty ? PANEL_EMPTY_STYLE : PANEL_BODY_STYLE),
            ...(status === "error" ? { color: "var(--error)" } : null),
            borderTop: "1px solid var(--border-soft)",
          }}
        >
          {panel.resultEmpty ? t("No output") : panel.result}
        </div>
      )}
      <ToolResultImages images={images} />
    </ToolCodePanel>
  );
}

function ToolResultImages({ images }: { images: ImageContent[] }) {
  const { t } = useI18n();
  const gallery = useMemo(
    () => images.map((image) => ({ alt: "", src: imageContentSrc(image) })).filter((item) => item.src),
    [images],
  );
  const lightbox = useImageLightbox(gallery);
  if (gallery.length === 0) return null;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "8px 10px" }}>
      {gallery.map((item, index) => (
        <Tooltip key={index} content={t("Click to expand")}>
          <span onClick={() => lightbox.openAt(item.src)} style={{ display: "inline-flex", cursor: "zoom-in" }}>
            <SmartImage
              src={item.src}
              alt=""
              style={{ maxWidth: 240, maxHeight: 240, borderRadius: "var(--radius-sm)", objectFit: "contain", display: "block", border: "1px solid var(--border)" }}
            />
          </span>
        </Tooltip>
      ))}
      {lightbox.lightbox}
    </div>
  );
}

