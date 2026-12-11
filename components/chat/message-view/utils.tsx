"use client";

import { useFormatCurrency } from "@/hooks/useFormatCurrency";
import { Tooltip } from "../../ui/Tooltip";
import { MermaidBlock } from "@/components/renderers/MermaidBlock";
import { EchartsBlock } from "@/components/renderers/EchartsBlock";
import { SvgBlock } from "@/components/renderers/SvgBlock";
import { CodeBlock } from "@/components/renderers/CodeBlock";
import { DiffBlock } from "@/components/renderers/DiffBlock";
import { PiWorkUiLegacyBlock } from "@/components/renderers/legacy/PiWorkUiLegacyBlock";
import { MarkdownImage } from "@/components/renderers/ImageLightbox";
import { ExternalLinkIcon } from "@/components/ui/icons";
import { FileKindIcon } from "@/components/files/FileKindIcon";
import { resolveFileLink, resolveMarkdownImageSrc } from "@/lib/shared/file-link";
import { fileKindOf } from "@/lib/shared/file-kind";
import { resolveExternalHref } from "@/lib/shared/external-link";
import { browserPanelAvailable, openInBrowserPanel } from "@/lib/client/browser-panel-opener";
import { downloadFile } from "@/lib/client/file-download";
import { openFileLinkTarget } from "@/lib/client/file-link-open";
import { useOptionalContextMenu } from "@/components/ui/ContextMenu";
import { useI18n } from "@/hooks/useI18n";
import { formatToolDuration } from "@/lib/shared/tool-duration";
import { formatTtft, formatTps, type CallMetricsAggregate } from "@/lib/shared/model-call-metrics";
import { useFileLinkHandler, useMarkdownRuntime, usePiWorkUiReply } from "./context";

export function formatTime(ts?: number): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (isToday) return time;
  const date = d.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
  });
  return `${date} ${time}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 1000) return "<1s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  const parts = [`${h}h`];
  if (remM > 0) parts.push(`${remM}m`);
  if (remM === 0 && remS > 0) parts.push(`${remS}s`);
  return parts.join(" ");
}

export function highlightKeywords(text: string, keywords?: string[], isSearchMatch?: boolean): React.ReactNode {
  if (!keywords || keywords.length === 0 || !isSearchMatch) return text;
  const escaped = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = escaped.join("|");
  const regex = new RegExp(pattern, "gi");
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <mark key={key++} className="search-highlight">
        {match[0]}
      </mark>,
    );
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : text;
}

export function highlightTextAsHtml(text: string, keywords?: string[], isSearchMatch?: boolean): string {
  if (!keywords || keywords.length === 0 || !isSearchMatch) return text;
  const escaped = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = escaped.join("|");
  const regex = new RegExp(pattern, "gi");
  return text.replace(regex, (match) => `<mark class="search-highlight">${match}</mark>`);
}

function MarkdownCode({
  className,
  children,
  ...props
}: { className?: string; children?: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  const { isStreaming } = useMarkdownRuntime();
  const piWorkUiReply = usePiWorkUiReply();
  const lang = className?.replace("language-", "") ?? "";
  const raw = String(children ?? "");
  const isBlock = className?.includes("language-") || raw.includes("\n");
  if (isBlock) {
    if (lang === "mermaid") {
      return <MermaidBlock key={raw} code={raw.replace(/\n$/, "")} isStreaming={isStreaming} />;
    }
    if (lang === "svg") {
      return <SvgBlock key={raw} code={raw.replace(/\n$/, "")} isStreaming={isStreaming} />;
    }
    if (lang === "echarts") {
      return <EchartsBlock key={raw} code={raw.replace(/\n$/, "")} isStreaming={isStreaming} />;
    }
    if (lang === "diff") {
      return <DiffBlock key={raw} code={raw.replace(/\n$/, "")} isStreaming={isStreaming} />;
    }
    if (lang === "pi-work-ui") {
      return (
        <PiWorkUiLegacyBlock
          key={raw}
          source={raw.replace(/\n$/, "")}
          isStreaming={isStreaming}
          onReply={piWorkUiReply ?? undefined}
        />
      );
    }
    return <CodeBlock code={raw.replace(/\n$/, "")} lang={lang} isStreaming={isStreaming} />;
  }
  return (
    <code
      style={{
        background: "var(--bg-subtle)",
        padding: "1px 4px",
        borderRadius: "var(--radius-xs)",
        fontFamily: "var(--font-mono)",
        fontSize: "0.9em",
        color: "var(--accent-hover)",
      }}
      {...props}
    >
      {children}
    </code>
  );
}

function MarkdownPre({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

function MarkdownTable({ children }: { children?: React.ReactNode }) {
  return (
    <div className="markdown-table-scroll">
      <table>{children}</table>
    </div>
  );
}

function MarkdownInlineImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const { onImageClick, baseDir } = useMarkdownRuntime();
  return (
    <MarkdownImage
      src={src}
      alt={alt}
      resolveSrc={(s) => resolveMarkdownImageSrc(s, baseDir)}
      onImageClick={onImageClick}
    />
  );
}

function MarkdownLink({ href, children, ...props }: React.ComponentPropsWithoutRef<"a">) {
  const { t } = useI18n();
  const contextMenu = useOptionalContextMenu();
  const handler = useFileLinkHandler();
  const target = handler ? resolveFileLink(href, handler.cwd) : null;
  if (handler && target) {
    const line = target.line;
    return (
      <Tooltip content={line === undefined ? target.path : `${target.path}:${line}`}>
        <a
          {...props}
          href={href}
          className={["markdown-file-link", props.className].filter(Boolean).join(" ")}
          style={{ cursor: "pointer", ...props.style }}
          onContextMenu={
            contextMenu
              ? (event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const { clientX: x, clientY: y, currentTarget: triggerElement } = event;
                  void handler
                    .isDirectory(target.path)
                    .catch(() => false)
                    .then((isDir) => {
                      const downloadItem = {
                        key: "download",
                        label: t("Download"),
                        onSelect: () => downloadFile(target.path, target.name),
                      };
                      const openItem = {
                        key: "open",
                        label: t("Open in panel"),
                        onSelect: () => handler.openFile(target.path, target.name, line),
                      };
                      const revealItem = {
                        key: "reveal",
                        label: t("Reveal in explorer"),
                        onSelect: () => handler.revealInExplorer?.(target.path),
                      };
                      contextMenu.open({
                        x,
                        y,
                        triggerElement,
                        items: isDir ? [downloadItem, revealItem] : [downloadItem, openItem],
                      });
                    });
                }
              : undefined
          }
          onClick={(event) => {
            event.preventDefault();
            void openFileLinkTarget(target, handler);
          }}
        >
          <FileKindIcon kind={fileKindOf(target.name)} className="markdown-file-link-icon" />
          <span className="markdown-file-link-label">{children}</span>
        </a>
      </Tooltip>
    );
  }
  const externalUrl = href
    ? resolveExternalHref({
        href,
        baseUrl: typeof window === "undefined" ? "" : window.location.href,
      })
    : null;
  if (!externalUrl) {
    return (
      <a {...props} href={href}>
        {children}
      </a>
    );
  }
  return (
    <Tooltip content={href ?? ""}>
      <a
        {...props}
        href={href}
        onContextMenu={
          contextMenu
            ? (event) => {
                event.preventDefault();
                event.stopPropagation();
                contextMenu.open({
                  x: event.clientX,
                  y: event.clientY,
                  triggerElement: event.currentTarget,
                  items: [
                    {
                      key: "browser_panel",
                      label: t("Open in browser panel"),
                      disabled: !browserPanelAvailable(),
                      onSelect: () => openInBrowserPanel(externalUrl),
                    },
                  ],
                });
              }
            : undefined
        }
      >
        {children}
        {"\u2060"}
        <ExternalLinkIcon className="markdown-link-icon" />
      </a>
    </Tooltip>
  );
}

export const MARKDOWN_COMPONENTS = {
  code: MarkdownCode,
  pre: MarkdownPre,
  img: MarkdownInlineImage,
  a: MarkdownLink,
  table: MarkdownTable,
};

export interface UsageIconsProps {
  usage?: { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number } } | null;
  durationMs?: number;
  scopeLabel?: string;
}

export function UsageIcons({ usage, durationMs, scopeLabel }: UsageIconsProps) {
  const { formatCost, currency } = useFormatCurrency();
  const inputDenom = usage ? usage.input + usage.cacheRead : 0;
  const cacheHitRate = inputDenom > 0 ? ((usage?.cacheRead ?? 0) / inputDenom) * 100 : 0;
  const items: Array<{ key: string; label: string; compact: string; icon: React.ReactNode }> = [];
  if (usage?.input) {
    items.push({
      key: "in",
      label: `${usage.input.toLocaleString()} in · ${cacheHitRate.toFixed(1)}% cached`,
      compact: usage.input.toLocaleString(),
      icon: (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 9.5v-7" />
          <polyline points="3 6 6 2.5 9 6" />
        </svg>
      ),
    });
  }
  if (usage?.output) {
    items.push({
      key: "out",
      label: `${usage.output.toLocaleString()} out`,
      compact: usage.output.toLocaleString(),
      icon: (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 2.5v7" />
          <polyline points="3 6 6 9.5 9 6" />
        </svg>
      ),
    });
  }
  if (usage && (usage.cacheRead || usage.cacheWrite)) {
    items.push({
      key: "cache",
      label: `${cacheHitRate.toFixed(1)}% cache hit`,
      compact: `${cacheHitRate.toFixed(0)}%`,
      icon: (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <ellipse cx="6" cy="3.5" rx="3.5" ry="1.4" />
          <path d="M2.5 3.5v2.6c0 .77 1.57 1.4 3.5 1.4s3.5-.63 3.5-1.4V3.5" />
          <path d="M2.5 6.1v2.6c0 .77 1.57 1.4 3.5 1.4s3.5-.63 3.5-1.4V6.1" />
        </svg>
      ),
    });
  }
  if (typeof usage?.cost?.total === "number" && usage.cost.total > 0) {
    const usd = usage.cost.total;
    const formatted = formatCost(usd);
    const tooltipLabel = currency === "CNY" ? `${formatted}  (≈ $${usd.toFixed(4)} USD)` : formatted;
    items.push({
      key: "cost",
      label: tooltipLabel,
      compact: formatCost(usd),
      icon: (
        <svg
          width="11"
          height="11"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 1.5v9" />
          <path d="M8 3.2c-.5-.9-2.2-1.2-3-.6-.8.6-.7 1.7.2 2.2l1.9.9c1 .5 1 1.7.1 2.3-.9.7-2.7.3-3.2-.7" />
        </svg>
      ),
    });
  }
  if (items.length === 0) return null;
  const duration = formatToolDuration(durationMs);
  if (duration) {
    const target = items.find((item) => item.key === "out") ?? items[items.length - 1];
    target.label = `${target.label} · ${duration}`;
  }
  if (scopeLabel) {
    for (const item of items) item.label = `${item.label} · ${scopeLabel}`;
  }
  return (
    <>
      {items.map((item) => (
        <Tooltip key={item.key} content={item.label}>
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "var(--text-dim)", fontSize: 11 }}
          >
            {item.icon}
            <span>{item.compact}</span>
          </span>
        </Tooltip>
      ))}
    </>
  );
}

export function CallMetricsBadges({ metrics }: { metrics?: CallMetricsAggregate | null }) {
  const parts: string[] = [];
  const ttft = metrics?.avgTtftMs;
  if (typeof ttft === "number" && Number.isFinite(ttft) && ttft >= 0) {
    parts.push(`TTFT: ${formatTtft(ttft)}`);
  }
  const tps = metrics?.generationTps;
  if (typeof tps === "number" && Number.isFinite(tps) && tps > 0) {
    parts.push(`TPS: ${formatTps(tps)} tok/s`);
  }
  if (parts.length === 0) return null;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        color: "var(--text-dim)",
        fontSize: 11,
      }}
    >
      {parts.join(" ")}
    </span>
  );
}
