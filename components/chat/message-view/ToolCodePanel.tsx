"use client";

import type { ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTransientFlag } from "@/hooks/useTransientFlag";
import { copyText } from "@/lib/client/clipboard";
import { COPY, CHECK } from "@/lib/client/icon-paths";
import { MorphToggleIcon } from "@/components/ui/MorphToggleIcon";

export interface ToolCodePanelProps {
  header: ReactNode;
  copyText: string;
  children?: ReactNode;
}

export function ToolCodePanel({ header, copyText: text, children }: ToolCodePanelProps) {
  const { t } = useI18n();
  const [copied, flashCopied] = useTransientFlag();

  const copy = () => {
    copyText(text)
      .then(() => {
        flashCopied();
      })
      .catch(() => {
        console.warn("clipboard write failed");
      });
  };

  return (
    <div className="tool-code-panel">
      <div className="tool-code-panel__header">
        <div className="tool-code-panel__header-main">{header}</div>
        <button
          type="button"
          className="tool-code-panel__copy"
          data-copied={copied ? "true" : undefined}
          aria-label={copied ? t("Copied") : t("Copy")}
          onClick={copy}
        >
          <MorphToggleIcon from={COPY} to={CHECK} active={copied} size={12} />
          {copied && <span>{t("Copied")}</span>}
        </button>
      </div>
      {children != null && <div className="tool-code-panel__body">{children}</div>}
    </div>
  );
}
