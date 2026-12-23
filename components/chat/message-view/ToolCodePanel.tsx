"use client";

import type { ReactNode } from "react";
import { CopyIconButton } from "@/components/ui/CopyIconButton";

export interface ToolCodePanelProps {
  header: ReactNode;
  copyText: string;
  children?: ReactNode;
}

export function ToolCodePanel({ header, copyText, children }: ToolCodePanelProps) {
  return (
    <div className="tool-code-panel">
      <div className="tool-code-panel__header">
        <div className="tool-code-panel__header-main">{header}</div>
        <CopyIconButton text={copyText} />
      </div>
      {children != null && <div className="tool-code-panel__body">{children}</div>}
    </div>
  );
}
