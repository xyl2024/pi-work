"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "@/hooks/useI18n";
import { ToastProvider } from "@/components/ui/Toast";

export function H5Providers({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <ToastProvider>{children}</ToastProvider>
    </I18nProvider>
  );
}
