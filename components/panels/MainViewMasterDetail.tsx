"use client";

import { useCallback, useEffect, type ReactNode, type RefObject } from "react";
import { useContainerWidth } from "@/hooks/useContainerWidth";
import { usePanelEscapeGuard } from "@/hooks/usePanelEscapeGuard";
import { useI18n } from "@/hooks/useI18n";
import { resolveMainViewStage, MAIN_VIEW_LIST_WIDTH } from "@/lib/shared/main-view-layout";
import { resolveMainViewPop } from "@/lib/shared/main-view-pop";
import { MainViewBackButton, MainViewBackProvider } from "./MainViewBackButton";
import { useMainViewPop } from "@/components/main-view/MainViewPop";

export interface MainViewMasterDetailProps {
  containerRef: RefObject<HTMLDivElement | null>;
  titleKey: string | null;
  onBack: (() => void) | null;
  full?: ReactNode;
  list: ReactNode;
  detail: (onBack?: () => void) => ReactNode;
  hasDetail: boolean;
  onClearDetail: () => void;
  onExit?: () => void;
  visible?: boolean;
  focusKey?: string | null;
}

export function MainViewMasterDetail({
  containerRef,
  titleKey,
  onBack,
  full,
  list,
  detail,
  hasDetail,
  onClearDetail,
  onExit,
  visible = true,
  focusKey = null,
}: MainViewMasterDetailProps) {
  const { t } = useI18n();
  const { ref, width } = useContainerWidth<HTMLDivElement>(containerRef);
  const stage = resolveMainViewStage({ width, hasFull: full != null, hasDetail });

  useEffect(() => {
    if (!visible) return;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [focusKey, visible, ref]);

  const popWithinMainView = useCallback(() => {
    const step = resolveMainViewPop({ hasFull: full != null, hasDetail });
    if (step === "exit-full") {
      onBack?.();
      return true;
    }
    if (step === "clear-detail") {
      onClearDetail();
      return true;
    }
    return false;
  }, [full, hasDetail, onBack, onClearDetail]);

  useMainViewPop(popWithinMainView);

  usePanelEscapeGuard(
    containerRef,
    () => {
      if (popWithinMainView()) return;
      onExit?.();
    },
    visible,
  );

  return (
    <MainViewBackProvider onBack={onBack ?? onExit ?? null}>
      <div
        ref={ref}
        tabIndex={-1}
        style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0, outline: "none" }}
      >
        {stage === "full" ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
            {titleKey !== null && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, padding: "12px 16px 0" }}>
                <MainViewBackButton />
                <span
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: "var(--text)",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {t(titleKey)}
                </span>
              </div>
            )}
            <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}>{full}</div>
          </div>
        ) : stage === "split" ? (
          <div style={{ flex: 1, display: "flex", minHeight: 0, minWidth: 0 }}>
            <div
              style={{
                width: MAIN_VIEW_LIST_WIDTH,
                flexShrink: 0,
                minHeight: 0,
                minWidth: 0,
                borderRight: "1px solid var(--border)",
              }}
            >
              {list}
            </div>
            <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{detail()}</div>
          </div>
        ) : stage === "detail" ? (
          <div style={{ flex: 1, minHeight: 0, minWidth: 0 }}>{detail(onClearDetail)}</div>
        ) : (
          list
        )}
      </div>
    </MainViewBackProvider>
  );
}
