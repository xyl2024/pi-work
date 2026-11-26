"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vs } from "react-syntax-highlighter/dist/cjs/styles/prism";
import { vscDarkPlus } from "react-syntax-highlighter/dist/cjs/styles/prism";
import { useTheme } from "@/hooks/useTheme";
import { useI18n } from "@/hooks/useI18n";
import { useCollapseHeight } from "@/hooks/useCollapseHeight";
import { describeToolCall } from "@/lib/shared/tool-call-display";
import type { DiffLine, ToolCallStatus, ToolIconName, ToolPanel } from "@/lib/shared/tool-call-display";
import { extractToolResultContent, imageContentSrc } from "@/lib/shared/message-content";
import { LoaderCircle } from "lucide-react";
import { useImageLightbox } from "@/hooks/useImageLightbox";
import { SmartImage } from "@/components/ui/SmartImage";
import { Tooltip } from "@/components/ui/Tooltip";
import { useMarkdownComponents, highlightTextAsHtml } from "./utils";
import { TOOL_ICON_MAP } from "./tool-icons";
import { ToolCodePanel } from "./ToolCodePanel";
import { useCollapseNonce } from "./context";
import type { AssistantContentBlock, ImageContent, TextContent, ToolCallContent, ThinkingContent, ToolResultMessage } from "@/lib/shared/types";

export function BlockView({ block, toolResults, isStreaming, isLast, keywords, isSearchMatch, onImageClick, cwd }: { block: AssistantContentBlock; toolResults?: Map<string, ToolResultMessage>; isStreaming?: boolean; isLast?: boolean; keywords?: string[]; isSearchMatch?: boolean; onImageClick?: (src: string) => void; cwd?: string | null }) {
  if (block.type === "text") {
    return <TextBlock block={block as TextContent} keywords={keywords} isSearchMatch={isSearchMatch} isStreaming={isStreaming} onImageClick={onImageClick} />;
  }
  if (block.type === "thinking") {
    return <ThinkingBlock block={block as ThinkingContent} keywords={keywords} isSearchMatch={isSearchMatch} isStreaming={isLast && isStreaming} onImageClick={onImageClick} />;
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
          loaderSize={96}
          style={{ maxWidth: 240, maxHeight: 240, borderRadius: "var(--radius-sm)", objectFit: "contain", display: "block", border: "1px solid var(--border)" }}
        />
      </span>
    </Tooltip>
  );
}

function TextBlock({ block, keywords, isSearchMatch, isStreaming, onImageClick }: { block: TextContent; keywords?: string[]; isSearchMatch?: boolean; isStreaming?: boolean; onImageClick?: (src: string) => void }) {
  const text = highlightTextAsHtml(block.text, keywords, isSearchMatch);
  const components = useMarkdownComponents(isStreaming, onImageClick);

  return (
    <div className="markdown-body">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

function ThinkingBlock({ block, keywords, isSearchMatch, isStreaming, onImageClick }: { block: ThinkingContent; keywords?: string[]; isSearchMatch?: boolean; isStreaming?: boolean; onImageClick?: (src: string) => void }) {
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
  const components = useMarkdownComponents(isStreaming, onImageClick);
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) return;
    toggle();
  };
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const text = highlightTextAsHtml(block.thinking, keywords, isSearchMatch);

  const flowing = Boolean(isStreaming) && !expanded;
  const streamingLine = useMemo(() => {
    const newline = block.thinking.lastIndexOf("\n");
    const tail = newline === -1 ? block.thinking : block.thinking.slice(newline + 1);
    return tail.trim();
  }, [block.thinking]);

  return (
    <div
      onClick={handleClick}
      aria-expanded={expanded}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggle();
        }
      }}
      style={{
        height: contentHeight ?? "auto",
        overflow: "hidden",
        cursor: "pointer",
        transition: allowAnim ? "height var(--dur-slow) var(--ease-standard)" : "none",
      }}
    >
      <div ref={contentRef} style={{ overflow: "hidden" }}>
        <div
          className="thinking-header"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "2px 4px",
            fontSize: 12,
            textAlign: "left",
          }}
        >
          <span aria-hidden className="thinking-chevron" data-expanded={expanded ? "true" : "false"} style={{ display: "inline-flex", width: 10, color: "var(--text-dim)", flexShrink: 0 }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="9 6 15 12 9 18" />
            </svg>
          </span>
          {expanded ? (
            <span className="thinking-header-label" style={{ flexShrink: 0, color: "var(--text-dim)" }}>
              {t("Thinking")}
            </span>
          ) : (
            <span className="thinking-collapsed" data-follow-end={flowing || undefined}>
              <span className="thinking-collapsed-inner">
                {flowing ? streamingLine : thinkingPreview}
              </span>
            </span>
          )}
        </div>
        {expanded && (
          <div className="thinking-expanded markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {text}
            </ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}

function ToolCallBlock({ block, result, cwd }: { block: ToolCallContent; result?: ToolResultMessage; cwd?: string | null }) {
  const { t } = useI18n();
  const { isDark } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const collapseNonce = useCollapseNonce();
  const { contentRef, contentHeight, allowAnim } = useCollapseHeight<HTMLDivElement>();
  const view = useMemo(() => describeToolCall(block, result, { cwd, t }), [block, result, cwd, t]);

  const resultImages = extractToolResultContent(result).images;
  const imageCount = resultImages.length;

  const collapseLandedRef = useRef(collapseNonce > 0);
  const previousImageCountRef = useRef(imageCount);

  useEffect(() => {
    if (collapseNonce === 0) return;
    collapseLandedRef.current = true;
    setExpanded(false);
  }, [collapseNonce]);

  useEffect(() => {
    const imagesAppeared = imageCount > previousImageCountRef.current;
    previousImageCountRef.current = imageCount;
    if (imageCount === 0) return;
    if (!imagesAppeared && collapseLandedRef.current) return;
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
        <span title={view.summaryTitle ?? undefined} style={{ flex: 1, minWidth: 0, color: "var(--text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {view.summary}
        </span>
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
          {expanded && (view.panel.kind === "shell" ? (
            <ShellToolCallContent panel={view.panel} status={view.status} images={resultImages} isDark={isDark} />
          ) : view.panel.kind === "diff" ? (
            <DiffToolCallContent panel={view.panel} copyText={view.copyText} images={resultImages} />
          ) : view.panel.kind === "text" ? (
            <TextToolCallContent panel={view.panel} copyText={view.copyText} images={resultImages} />
          ) : (
            <JsonToolCallContent label={view.label} status={view.status} panel={view.panel} copyText={view.copyText} images={resultImages} />
          ))}
        </div>
      </div>
    </div>
  );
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
  added: { background: "var(--diff-add-bg)", color: "var(--diff-add-text)" },
  removed: { background: "var(--diff-del-bg)", color: "var(--diff-del-text)" },
};

function DiffToolCallContent({ panel, copyText, images }: {
  panel: DiffPanel;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  return (
    <ToolCodePanel
      copyText={copyText}
      header={
        <span
          title={panel.path || undefined}
          style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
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
                <span style={{ width: 16, flexShrink: 0, userSelect: "none" }}>{DIFF_LINE_SIGN[line.kind]}</span>
                <span>{line.text || " "}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div style={{ padding: "6px 10px", color: "var(--text-dim)", fontStyle: "italic", opacity: 0.6, fontSize: 12 }}>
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

function ShellToolCallContent({ panel, status, images, isDark }: {
  panel: ShellPanel;
  status: ToolCallStatus;
  images: ImageContent[];
  isDark: boolean;
}) {
  const { t } = useI18n();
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
      copyText={panel.command}
      header={
        <>
          <span
            aria-hidden
            style={{ width: 6, height: 6, marginTop: 6, borderRadius: "var(--radius-pill)", background: SHELL_STATUS_COLOR[status], flexShrink: 0 }}
          />
          {panel.cwdName && (
            <span style={{ flexShrink: 0, color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.5 }}>
              {panel.cwdName}
            </span>
          )}
          <span style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {panel.command}
          </span>
        </>
      }
    >
      {panel.output !== null && (panel.outputEmpty ? (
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
            style={isDark ? vscDarkPlus : vs}
            PreTag="pre"
            customStyle={bodyStyle}
            codeTagProps={{ style: codeTagStyle }}
          >
            {panel.output}
          </SyntaxHighlighter>
        </div>
      ))}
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

function TextToolCallContent({ panel, copyText, images }: {
  panel: TextPanel;
  copyText: string;
  images: ImageContent[];
}) {
  const { t } = useI18n();
  const hasBody = panel.body !== null && !panel.bodyEmpty && panel.body.trim() !== "";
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
      {panel.bodyEmpty ? (
        <div style={PANEL_EMPTY_STYLE}>{t("No output")}</div>
      ) : hasBody ? (
        <div data-scroll-inset style={PANEL_BODY_STYLE}>
          {panel.body}
        </div>
      ) : null}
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
  const resultText = panel.result !== null && !panel.resultEmpty && panel.result.trim() !== "" ? panel.result : null;
  return (
    <ToolCodePanel
      copyText={copyText}
      header={<span style={{ ...PANEL_HEADER_TEXT_STYLE, flex: 1 }}>{label}</span>}
    >
      <div data-scroll-inset style={PANEL_BODY_STYLE}>
        {panel.body}
      </div>
      {panel.result !== null && (panel.resultEmpty || resultText !== null) && (
        <div
          data-scroll-inset
          style={{
            ...(panel.resultEmpty ? PANEL_EMPTY_STYLE : PANEL_BODY_STYLE),
            ...(status === "error" ? { color: "var(--error)" } : null),
            borderTop: "1px solid var(--border-soft)",
          }}
        >
          {panel.resultEmpty ? t("No output") : resultText}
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
              loaderSize={96}
              style={{ maxWidth: 240, maxHeight: 240, borderRadius: "var(--radius-sm)", objectFit: "contain", display: "block", border: "1px solid var(--border)" }}
            />
          </span>
        </Tooltip>
      ))}
      {lightbox.lightbox}
    </div>
  );
}

