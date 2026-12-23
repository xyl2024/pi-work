"use client";

import { useCallback, useImperativeHandle, type Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTransientFlag } from "@/hooks/useTransientFlag";
import { copyText } from "@/lib/client/clipboard";
import { COPY, CHECK } from "@/lib/client/icon-paths";
import { MorphToggleIcon } from "./MorphToggleIcon";
import { Tooltip } from "./Tooltip";

export interface CopyIconButtonHandle {
  copy: () => void;
}

export interface CopyIconButtonProps {
  text: string | (() => string);
  size?: number;
  ref?: Ref<CopyIconButtonHandle>;
}

export function CopyIconButton({ text, size = 12, ref }: CopyIconButtonProps) {
  const { t } = useI18n();
  const [copied, flashCopied] = useTransientFlag();

  const copy = useCallback(() => {
    copyText(typeof text === "function" ? text() : text)
      .then(() => {
        flashCopied();
      })
      .catch(() => {
        console.warn("clipboard write failed");
      });
  }, [flashCopied, text]);

  useImperativeHandle(ref, () => ({ copy }), [copy]);

  const label = copied ? t("Copied") : t("Copy");

  return (
    <Tooltip content={label}>
      <button
        type="button"
        className="icon-action copy-icon-button"
        data-copied={copied ? "true" : undefined}
        aria-label={label}
        onClick={copy}
      >
        <MorphToggleIcon from={COPY} to={CHECK} active={copied} size={size} />
      </button>
    </Tooltip>
  );
}
