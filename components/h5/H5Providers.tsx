"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ContextMenuProvider } from "@/components/ui/ContextMenu";

export function H5Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <ToastProvider>
        <ContextMenuProvider>{children}</ContextMenuProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
