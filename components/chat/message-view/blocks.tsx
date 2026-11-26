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
import { describeToolCall, isToolResultEmpty } from "@/lib/shared/tool-call-display";
import type { DiffLine, ToolCallStatus, ToolIconName } from "@/lib/shared/tool-call-display";
import { extractToolResultContent, imageContentSrc } from "@/lib/shared/message-content";
import { LoaderCircle } from "lucide-react";
import { useImageLightbox } from "@/hooks/useImageLightbox";
import { SmartImage } from "@/components/ui/SmartImage";
import { Tooltip } from "@/components/ui/Tooltip";
import { useMarkdownComponents, highlightTextAsHtml } from "./utils";
import { TOOL_ICON_MAP } from "./tool-icons";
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

  const resultContent = extractToolResultContent(result);
  const resultText = result ? resultContent.text : null;
  const resultImages = resultContent.images;
  const imageCount = resultImages.length;
  const resultIsEmpty = isToolResultEmpty(result);
  const isError = result?.isError ?? false;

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

  const paramsJson = view.panel.kind === "json" ? view.panel.body : JSON.stringify(block.input, null, 2);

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
            <ShellToolCallContent
              toolName={block.toolName}
              command={view.panel.command}
              cwd={cwd}
              resultText={resultText}
              resultImages={resultImages}
              resultIsEmpty={resultIsEmpty}
              isError={isError}
              isDark={isDark}
            />
          ) : view.panel.kind === "diff" ? (
            <DiffToolCallContent lines={view.panel.lines} resultText={resultText} resultImages={resultImages} resultIsEmpty={resultIsEmpty} isError={isError} isDark={isDark} />
          ) : (
            <>
              <pre
                data-scroll-inset
                style={{
                  margin: 0,
                  padding: "8px 10px",
                  color: "var(--text-muted)",
                  fontSize: 12,
                  lineHeight: 1.5,
                  overflowX: "hidden",
                  overflowY: "auto",
                  background: "var(--bg-subtle)",
                  borderTop: toolContentBorderTop(isError),
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-all",
                }}
              >
                {paramsJson}
              </pre>
              {result && <PairedResult text={resultText ?? ""} images={resultImages} isEmpty={resultIsEmpty} isError={isError} />}
            </>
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

function toolContentBorderTop(isError: boolean): string {
  return isError ? "1px solid color-mix(in srgb, var(--error) 25%, transparent)" : "1px solid color-mix(in srgb, var(--success) 20%, transparent)";
}

function DiffToolCallContent({ lines, resultText, resultImages, resultIsEmpty, isError, isDark }: {
  lines: DiffLine[];
  resultText: string | null;
  resultImages: ImageContent[];
  resultIsEmpty: boolean;
  isError: boolean;
  isDark: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      data-scroll-inset
      style={{
        overflow: "hidden",
        background: isDark ? "#1e1e1e" : "#fafafa",
        borderTop: toolContentBorderTop(isError),
        fontFamily: "var(--font-mono)",
        fontSize: 12,
        lineHeight: 1.5,
      }}
    >
      <div className="no-scrollbar" style={{ overflowX: "auto", padding: 0, scrollbarWidth: "none" }}>
        <div style={{ display: "inline-block", minWidth: "100%" }}>
          {lines.length > 0 ? lines.map((line, index) => (
            <div
              key={`${line.kind}-${index}`}
              style={{
                display: "flex",
                width: "100%",
                padding: "1px 10px",
                color: line.kind === "added" ? (isDark ? "#b7f7c0" : "#166534") : (isDark ? "#ffc1c1" : "#991b1b"),
                background: line.kind === "added"
                  ? (isDark ? "color-mix(in srgb, var(--success) 22%, transparent)" : "color-mix(in srgb, var(--success) 13%, transparent)")
                  : (isDark ? "color-mix(in srgb, var(--error) 22%, transparent)" : "color-mix(in srgb, var(--error) 14%, transparent)"),
                whiteSpace: "pre",
              }}
            >
              <span style={{ width: 16, flexShrink: 0, userSelect: "none" }}>{line.kind === "added" ? "+" : "-"}</span>
              <span>{line.text || " "}</span>
            </div>
          )) : (
            <div style={{ padding: "4px 10px", color: "var(--text-dim)" }}>{t("Empty")}</div>
          )}
        </div>
      </div>
      {resultText !== null && <PairedResult text={resultText} images={resultImages} isEmpty={resultIsEmpty} isError={isError} />}
    </div>
  );
}

function ShellToolCallContent({ toolName, command, cwd, resultText, resultImages, resultIsEmpty, isError, isDark }: {
  toolName: string;
  command: string;
  cwd?: string | null;
  resultText: string | null;
  resultImages: ImageContent[];
  resultIsEmpty: boolean;
  isError: boolean;
  isDark: boolean;
}) {
  const { t } = useI18n();
  const isPowerShell = toolName === "powershell";
  const language = isPowerShell ? "powershell" : "bash";
  const cwdBase = cwd?.replace(/\\/g, "/").split("/").pop() || "";
  const prompt = isPowerShell
    ? (cwdBase ? `PS ${cwdBase}> ` : "PS> ")
    : (cwdBase ? `${cwdBase} % ` : "% ");
  const terminalBg = isDark ? "#1e1e1e" : "#f7f7f7";
  const fg = isDark ? "#d4d4d4" : "#24292e";
  const dimFg = isDark ? "#9ca3af" : "#6b7280";
  return (
    <div
      data-scroll-inset
      style={{
        padding: "8px 10px",
        background: terminalBg,
        borderTop: toolContentBorderTop(isError),
        color: fg,
        fontFamily: "var(--font-mono)",
        fontSize: 12,
        lineHeight: 1.5,
        overflowX: "auto",
        whiteSpace: "pre-wrap",
      }}
    >
      <span style={{ color: isError ? "var(--error)" : "var(--success)" }}>{prompt}</span>
      <SyntaxHighlighter
        language={language}
        style={isDark ? vscDarkPlus : vs}
        PreTag="span"
        customStyle={{ margin: 0, padding: 0, background: terminalBg, fontSize: "inherit", lineHeight: "inherit", display: "inline", border: "none", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
        codeTagProps={{ style: { background: terminalBg, fontFamily: "inherit", whiteSpace: "pre-wrap", wordBreak: "break-word", border: "none" } }}
      >
        {command}
      </SyntaxHighlighter>
      {resultText !== null && (resultText.trim() !== "" || resultImages.length === 0) && (
        resultIsEmpty ? (
          <pre
            style={{
              margin: 0,
              marginTop: "1.5em",
              padding: 0,
              color: isError ? "var(--error)" : dimFg,
              font: "inherit",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontStyle: "italic",
              opacity: 0.6,
            }}
          >
            {`(${t("No output")})`}
          </pre>
        ) : isError ? (
          <pre
            style={{
              margin: 0,
              marginTop: "1.5em",
              padding: 0,
              color: "var(--error)",
              font: "inherit",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {resultText}
          </pre>
        ) : (
          <SyntaxHighlighter
            language={language}
            style={isDark ? vscDarkPlus : vs}
            PreTag="pre"
            customStyle={{ margin: 0, marginTop: "1.5em", padding: 0, background: terminalBg, fontSize: "inherit", lineHeight: "inherit", border: "none", whiteSpace: "pre-wrap", wordBreak: "break-word" }}
            codeTagProps={{ style: { background: terminalBg, fontFamily: "inherit", whiteSpace: "pre-wrap", wordBreak: "break-word", border: "none" } }}
          >
            {resultText}
          </SyntaxHighlighter>
        )
      )}
      <ToolResultImages images={resultImages} />
    </div>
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

function PairedResult({ text, images, isEmpty, isError }: {
  text: string;
  images: ImageContent[];
  isEmpty: boolean;
  isError: boolean;
}) {
  const { t } = useI18n();
  const showText = text.trim() !== "" || images.length === 0;
  return (
    <div
      style={{
        borderTop: `1px solid ${isError ? "color-mix(in srgb, var(--error) 30%, transparent)" : "color-mix(in srgb, var(--success) 15%, transparent)"}`,
        background: isError ? "color-mix(in srgb, var(--error) 4%, transparent)" : "var(--bg-subtle)",
      }}
    >
      <ToolResultImages images={images} />
      {showText && <pre
        data-scroll-inset
        style={{
          margin: 0,
          padding: "8px 10px",
          color: isError ? "var(--error)" : (isEmpty ? "var(--text-dim)" : "var(--text-muted)"),
          fontSize: 12,
          lineHeight: 1.5,
          overflowX: "hidden",
          overflowY: "auto",
          maxHeight: 400,
          background: "var(--bg)",
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          fontStyle: isEmpty ? "italic" : "normal",
          opacity: isEmpty ? 0.6 : 1,
        }}
      >
        {isEmpty ? `(${t("No output")})` : text}
      </pre>}
    </div>
  );
}
