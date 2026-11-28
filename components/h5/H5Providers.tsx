"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";
import { ContextMenuProvider } from "@/components/ui/ContextMenu";
import { PermissionProvider } from "@/hooks/usePendingPermissions";

export function H5Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <ToastProvider>
        <PermissionProvider>
          <ContextMenuProvider>{children}</ContextMenuProvider>
        </PermissionProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
