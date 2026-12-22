"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useI18n } from "@/hooks/useI18n";
import type { CompactionPoint } from "@/lib/shared/types";
import { DividerShell } from "./DividerShell";

interface Props {
  point: CompactionPoint;
}

export function CompactionDivider({ point }: Props) {
  const { t } = useI18n();
  const tokenStr = point.tokensBefore.toLocaleString();

  return (
    <DividerShell
      icon={
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="4 14 10 14 10 20" />
          <polyline points="20 10 14 10 14 4" />
          <line x1="14" y1="10" x2="21" y2="3" />
          <line x1="3" y1="21" x2="10" y2="14" />
        </svg>
      }
      title={t("Context compacted")}
      note={t("Compacted from {n} tokens", { n: tokenStr })}
      collapsedLabel={t("View summary")}
      expandedLabel={t("Collapse")}
      expansionKey={`compaction:${point.entryId}`}
    >
      <div
        style={{
          marginTop: 10,
          fontSize: 12.5,
          lineHeight: 1.6,
          color: "var(--text)",
          userSelect: "text",
        }}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            pre({ children }) {
              return <>{children}</>;
            },
            code({ className, children }) {
              const raw = String(children ?? "");
              if (className?.includes("language-") || raw.includes("\n")) {
                return (
                  <pre
                    style={{
                      background: "var(--bg-selected)",
                      padding: "10px 12px",
                      borderRadius: "var(--radius-sm)",
                      overflow: "auto",
                      fontFamily: "var(--font-mono)",
                      fontSize: 12,
                      lineHeight: 1.5,
                    }}
                  >
                    <code className={className}>{children}</code>
                  </pre>
                );
              }
              return (
                <code
                  style={{
                    background: "var(--bg-selected)",
                    padding: "1px 4px",
                    borderRadius: "var(--radius-xs)",
                    fontFamily: "var(--font-mono)",
                    fontSize: "0.9em",
                    color: "var(--accent)",
                  }}
                >
                  {children}
                </code>
              );
            },
          }}
        >
          {point.summary}
        </ReactMarkdown>
      </div>
    </DividerShell>
  );
}
