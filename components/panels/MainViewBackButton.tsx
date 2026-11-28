"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useI18n } from "@/hooks/useI18n";
import { ArrowLeftIcon } from "@/components/ui/icons";
import { IconButton } from "@/components/ui/IconButton";

interface MainViewBackSlot {
  onBack: () => void;
}

const MainViewBackContext = createContext<MainViewBackSlot | null>(null);

export function MainViewBackProvider({
  onBack,
  children,
}: {
  onBack: (() => void) | null;
  children: ReactNode;
}) {
  const value = useMemo(() => (onBack === null ? null : { onBack }), [onBack]);
  if (value === null) return <>{children}</>;
  return <MainViewBackContext.Provider value={value}>{children}</MainViewBackContext.Provider>;
}

export function MainViewBackButton({ onBack }: { onBack?: () => void } = {}) {
  const { t } = useI18n();
  const slot = useContext(MainViewBackContext);
  const action = onBack ?? slot?.onBack ?? null;
  if (action === null) return null;
  return (
    <IconButton
      label={t("Back")}
      size="xs"
      onClick={action}
      icon={<ArrowLeftIcon width={14} height={14} aria-hidden="true" />}
    />
  );
}
