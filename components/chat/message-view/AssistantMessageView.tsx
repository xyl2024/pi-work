"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTransientFlag } from "@/hooks/useTransientFlag";
import { useImageLightbox } from "@/hooks/useImageLightbox";
import { resolveImageSrc } from "@/lib/shared/file-link";
import { useToast } from "../../ui/Toast";
import { exportMessageAsPng, MESSAGE_ACTION_ROW_CLASS } from "@/lib/client/export-message-card";
import { copyText } from "@/lib/client/clipboard";
import { downloadMessageRequestBody } from "@/lib/client/request-body-download";
import { Tooltip } from "../../ui/Tooltip";
import { MorphToggleIcon } from "../../ui/MorphToggleIcon";
import { extractImageGallery, type ImageItem } from "@/components/renderers/ImageLightbox";
import { COPY, CHECK } from "@/lib/client/icon-paths";
import { ProviderIcon, ProviderGearIcon, resolveProviderIcon } from "../../ui/ProviderIcon";
import { VolumeIcon } from "../../ui/icons";
import { BlockView } from "./blocks";
import { ExpansionScope } from "./expansion-state";
import { CallMetricsBadges, formatTime, UsageIcons } from "./utils";
import { useMessageCallMetricsAggregate } from "./context";
import { extractMessageText, imageContentSrc } from "@/lib/shared/message-content";
import { readAloudPlayer, useReadAloud } from "@/lib/client/read-aloud-player";
import { hasReadableReadAloudText, readAloudErrorMessageKey, readAloudTextFromMessage } from "@/lib/shared/read-aloud";
import { modelDisplayName } from "@/lib/shared/model-display";
import type { AssistantContentBlock, AssistantMessage, ToolResultMessage } from "@/lib/shared/types";
import type { TurnCallSummary } from "@/lib/shared/turn-call-metrics";

interface AssistantMessageViewProps {
  message: AssistantMessage;
  isStreaming?: boolean;
  toolResults?: Map<string, ToolResultMessage>;
  modelNames?: Record<string, string>;
  modelIcons?: Record<string, string>;
  showTimestamp?: boolean;
  keywords?: string[];
  isSearchMatch?: boolean;
  afterContent?: React.ReactNode;
  cwd?: string | null;
  sessionId?: string | null;
  entryId?: string;
  readAloud?: boolean;
  variant?: "answer" | "process";
  spacing?: number;
  turnSummary?: TurnCallSummary | null;
  hideCards?: boolean;
}

function blockExpansionScope(message: AssistantMessage, block: AssistantContentBlock, index: number): string | null {
  if (block.type === "toolCall") return `tool-call:${block.toolCallId}`;
  if (block.type === "thinking" && typeof message.timestamp === "number") {
    return `thinking:${message.timestamp}:${index}`;
  }
  return null;
}

function AssistantMessageViewInner({
  message,
  isStreaming,
  toolResults,
  modelNames,
  modelIcons,
  showTimestamp,
  keywords,
  isSearchMatch,
  afterContent,
  cwd,
  sessionId,
  entryId,
  readAloud,
  variant = "answer",
  spacing,
  turnSummary,
  hideCards,
}: AssistantMessageViewProps) {
  const { t } = useI18n();
  const toast = useToast();
  const time = showTimestamp ? formatTime(message.timestamp) : null;
  const ownCallMetrics = useMessageCallMetricsAggregate(message.timestamp);
  const callMetrics = turnSummary ? turnSummary.metrics : ownCallMetrics;
  const usage = turnSummary ? turnSummary.usage : message.usage;
  const durationMs = turnSummary ? turnSummary.durationMs : message.durationMs;
  const isProcess = variant === "process";
  const hideMeta = isProcess || isStreaming;
  const blocks = useMemo(() => message.content ?? [], [message.content]);
  const gallery = useMemo<ImageItem[]>(() => {
    const out: ImageItem[] = [];
    for (const block of blocks) {
      if (block.type === "image") {
        const src = imageContentSrc(block);
        if (src && !out.some((entry) => entry.src === src)) out.push({ alt: "", src });
        continue;
      }
      if (block.type === "text" || block.type === "thinking") {
        const markdown = block.type === "text" ? block.text : block.thinking;
        for (const item of extractImageGallery(markdown, (raw) => resolveImageSrc(raw, cwd))) {
          if (!out.some((entry) => entry.src === item.src)) out.push(item);
        }
      }
    }
    return out;
  }, [blocks, cwd]);
  const lightbox = useImageLightbox(gallery);
  const [copied, flashCopied] = useTransientFlag();
  const [downloading, setDownloading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const messageRef = useRef<HTMLDivElement>(null);

  const readAloudState = useReadAloud();
  const readAloudKey = entryId ?? String(message.timestamp);
  const readAloudActive = readAloudState.key === readAloudKey;
  const readAloudPhase = readAloudActive ? readAloudState.phase : "idle";
  const readAloudText = useMemo(() => (readAloud ? readAloudTextFromMessage(message) : ""), [message, readAloud]);
  const readAloudLabel = t(
    readAloudPhase === "synthesizing"
      ? "Synthesizing..."
      : readAloudPhase === "playing"
        ? "Pause read aloud"
        : "Read aloud",
  );
  const readAloudErrorSeenRef = useRef(readAloudState.errorId);

  useEffect(() => {
    if (readAloudState.errorId === readAloudErrorSeenRef.current) return;
    readAloudErrorSeenRef.current = readAloudState.errorId;
    if (!readAloudState.error || readAloudState.errorKey !== readAloudKey) return;
    toast.show({
      kind: "error",
      message: t(readAloudErrorMessageKey(readAloudState.error)),
    });
  }, [readAloudState.errorId, readAloudState.error, readAloudState.errorKey, readAloudKey, t, toast]);

  const textContent = useMemo(() => extractMessageText(message), [message]);
  const copyableContent = useMemo(
    () =>
      textContent ||
      blocks
        .map((block) => {
          if (block.type === "text") return block.text;
          if (block.type === "thinking") return block.thinking;
          if (block.type === "toolCall") return `${block.toolName}(${JSON.stringify(block.input ?? {})})`;
          return "";
        })
        .filter(Boolean)
        .join("\n"),
    [blocks, textContent],
  );
  const copyContent = () => {
    copyText(copyableContent)
      .then(() => {
        flashCopied();
      })
      .catch(() => {
        console.warn("clipboard write failed");
      });
  };

  const downloadRequestBody = async () => {
    if (!sessionId || downloading) return;
    setDownloading(true);
    try {
      const result = await downloadMessageRequestBody({
        sessionId,
        messageId: String(message.timestamp),
      });
      if (result === "not-recorded") {
        toast.show({ kind: "info", message: t("No request body was captured for this message") });
      } else if (result === "failed") {
        toast.show({ kind: "error", message: t("Failed to download request body") });
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleExport = async () => {
    const element = messageRef.current;
    if (!element || exporting) return;
    setExporting(true);
    try {
      await exportMessageAsPng(element, "20px 24px 28px");
      toast.show({ kind: "success", message: t("Message card exported") });
    } catch (error) {
      console.warn("export message failed:", error);
      toast.show({ kind: "error", message: t("Failed to export image") });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div ref={messageRef} style={{ marginBottom: spacing ?? 16 }}>
      <div
        style={{
          fontSize: 13,
          color: "var(--text-dim)",
          marginBottom: 8,
          display: hideMeta ? "none" : "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        {message.provider && (
          <>
            <ProviderIcon
              id={resolveProviderIcon(message.provider, message.model, modelIcons) ?? ""}
              size={16}
              fallback={<ProviderGearIcon size={16} />}
            />
            <span>
              {message.provider} - {modelDisplayName(modelNames, message.provider, message.model)}
            </span>
          </>
        )}
        {!isStreaming && <CallMetricsBadges metrics={callMetrics} />}
      </div>

      {!isStreaming && message.stopReason === "error" && (
        <div
          style={{
            padding: "8px 12px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid color-mix(in srgb, var(--error) 45%, transparent)",
            background: "color-mix(in srgb, var(--error) 6%, transparent)",
            color: "var(--error)",
            fontSize: 12,
            fontFamily: "var(--font-mono)",
            marginBottom: 8,
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
        >
          {t("Error")}: {message.errorMessage ?? t("Model call failed")}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {blocks.map((block, index) => (
          <ExpansionScope key={index} id={blockExpansionScope(message, block, index)}>
            <BlockView
              block={block}
              toolResults={toolResults}
              isStreaming={isStreaming}
              isLast={index === blocks.length - 1}
              keywords={keywords}
              isSearchMatch={isSearchMatch}
              onImageClick={lightbox.openAt}
              cwd={cwd}
              hideCards={hideCards}
            />
          </ExpansionScope>
        ))}
      </div>

      {afterContent}

      <div
        className={MESSAGE_ACTION_ROW_CLASS}
        style={{ display: hideMeta ? "none" : "flex", alignItems: "center", gap: 8, marginTop: 8 }}
      >
        {!isStreaming && (
          <Tooltip content={t("Copy message")}>
            <button
              onClick={copyContent}
              aria-label={t("Copy message")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                padding: 0,
                background: "none",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: copied ? "var(--accent)" : "var(--text-dim)",
                cursor: "pointer",
                transition: "color var(--dur-base)",
              }}
              onMouseEnter={(e) => {
                if (!copied) e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                if (!copied) e.currentTarget.style.color = "var(--text-dim)";
              }}
            >
              <MorphToggleIcon from={COPY} to={CHECK} active={copied} size={11} strokeWidth={1.8} />
            </button>
          </Tooltip>
        )}
        {!isStreaming && (
          <Tooltip content={t("Share this message card")}>
            <button
              onClick={handleExport}
              disabled={exporting}
              aria-label={t("Share this message card")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                padding: 0,
                background: "none",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: "var(--text-dim)",
                cursor: exporting ? "wait" : "pointer",
                transition: "color var(--dur-base)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--text-dim)";
              }}
            >
              {exporting ? (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  style={{ flexShrink: 0, animation: "spin 0.8s linear infinite" }}
                  aria-hidden="true"
                >
                  <path d="M12 2a10 10 0 0 1 10 10" />
                </svg>
              ) : (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              )}
            </button>
          </Tooltip>
        )}
        {!isStreaming && sessionId && (
          <Tooltip content={t("Download request body")}>
            <button
              onClick={downloadRequestBody}
              disabled={downloading}
              aria-label={t("Download request body")}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                padding: 0,
                background: "none",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: "var(--text-dim)",
                cursor: downloading ? "wait" : "pointer",
                transition: "color var(--dur-base)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--text-dim)";
              }}
            >
              {downloading ? (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  style={{ flexShrink: 0, animation: "spin 0.8s linear infinite" }}
                  aria-hidden="true"
                >
                  <path d="M12 2a10 10 0 0 1 10 10" />
                </svg>
              ) : (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              )}
            </button>
          </Tooltip>
        )}
        {!isStreaming && readAloud && hasReadableReadAloudText(readAloudText) && (
          <Tooltip content={readAloudLabel}>
            <button
              onClick={() => readAloudPlayer.toggle(readAloudKey, readAloudText)}
              disabled={readAloudPhase === "synthesizing"}
              aria-label={readAloudLabel}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 22,
                height: 22,
                padding: 0,
                background: "none",
                border: "none",
                borderRadius: "var(--radius-sm)",
                color: readAloudActive ? "var(--accent)" : "var(--text-dim)",
                cursor: readAloudPhase === "synthesizing" ? "wait" : "pointer",
                transition: "color var(--dur-base)",
              }}
              onMouseEnter={(e) => {
                if (!readAloudActive) e.currentTarget.style.color = "var(--accent)";
              }}
              onMouseLeave={(e) => {
                if (!readAloudActive) e.currentTarget.style.color = "var(--text-dim)";
              }}
            >
              {readAloudPhase === "synthesizing" ? (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  style={{ flexShrink: 0, animation: "spin 0.8s linear infinite" }}
                  aria-hidden="true"
                >
                  <path d="M12 2a10 10 0 0 1 10 10" />
                </svg>
              ) : readAloudPhase === "playing" ? (
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                >
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              ) : (
                <VolumeIcon size={12} strokeWidth={1.8} style={{ flexShrink: 0 }} />
              )}
            </button>
          </Tooltip>
        )}
        {!isStreaming && (usage || time) && (
          <span
            style={{
              marginLeft: "auto",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <UsageIcons
              usage={usage}
              durationMs={durationMs ?? undefined}
              scopeLabel={turnSummary ? t("this turn") : undefined}
            />
            {time && <span style={{ fontSize: 10, color: "var(--text-dim)" }}>{time}</span>}
          </span>
        )}
      </div>
      {lightbox.lightbox}
    </div>
  );
}

export const AssistantMessageView = memo(AssistantMessageViewInner);
AssistantMessageView.displayName = "AssistantMessageView";
