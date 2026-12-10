"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { usePanelEscapeGuard } from "@/hooks/usePanelEscapeGuard";
import { copyText } from "@/lib/client/clipboard";
import { MainViewBackProvider } from "@/components/panels/MainViewBackButton";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import { MainViewGhostButton } from "@/components/main-view/MainViewButtons";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewState } from "@/components/main-view/MainViewState";
import {
  openDingTalk,
  reloadDingTalkStatus,
  useDingTalkPanel,
} from "@/lib/client/dingtalk-panel";
import { selectMainViewContentPhase } from "@/lib/shared/main-view-list-state";
import {
  DINGTALK_DWS_INSTALL_COMMAND,
  dingtalkAuthLabelKey,
  type DingTalkAuthStatus,
} from "@/lib/shared/dingtalk-auth";

export function DingTalkMainView({
  onExit,
  visible = true,
}: {
  onExit?: () => void;
  visible?: boolean;
}) {
  const { t } = useI18n();
  const { view } = useDingTalkPanel();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const phase = selectMainViewContentPhase({ loaded: view.loaded, error: view.loadError });

  useEffect(() => {
    openDingTalk();
  }, []);

  usePanelEscapeGuard(containerRef, () => onExit?.(), visible);

  useEffect(() => {
    if (!visible) return;
    const element = containerRef.current;
    if (element && !element.contains(document.activeElement)) {
      element.focus({ preventScroll: true });
    }
  }, [visible]);

  return (
    <MainViewBackProvider onBack={onExit ?? null}>
      <MainViewContainer containerRef={containerRef} tabIndex={-1} style={{ outline: "none" }}>
        <MainViewHeader title={t("DingTalk connections")} />
        <div
          data-scroll-wide
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "12px 16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          {phase === "error" && (
            <MainViewState
              phase="error"
              errorMessage={view.loadError}
              onRetry={reloadDingTalkStatus}
            />
          )}
          {phase === "loading" && <MainViewState phase="loading" skeletonRows={2} />}
          {phase === "ready" && view.status !== null && <AuthStatus status={view.status} />}
        </div>
      </MainViewContainer>
    </MainViewBackProvider>
  );
}

function AuthStatus({ status }: { status: DingTalkAuthStatus }) {
  const { t } = useI18n();

  return (
    <>
      <div style={{ fontSize: 13, color: "var(--text)" }}>
        {t(dingtalkAuthLabelKey(status.phase))}
      </div>
      {status.phase === "not-installed" && <InstallCommand />}
      {status.phase === "signed-in" && status.account !== null && (
        <AccountLine
          corpName={status.account.corpName}
          userName={status.account.userName}
          expiresAt={status.account.expiresAt}
        />
      )}
      {status.phase === "unreadable" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            {t("dingtalk.unreadableHint")}
          </div>
          <pre
            style={{
              margin: 0,
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              lineHeight: 1.6,
              color: "var(--text-muted)",
              background: "var(--bg)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-sm)",
              padding: "8px 10px",
              overflowX: "auto",
              whiteSpace: "pre-wrap",
            }}
          >
            {[status.reason, status.detail].filter((line) => line !== null).join("\n")}
          </pre>
        </div>
      )}
      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("dingtalk.sendOnly")}</div>
    </>
  );
}

function InstallCommand() {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await copyText(DINGTALK_DWS_INSTALL_COMMAND);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        <code
          style={{
            flex: 1,
            minWidth: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 11,
            lineHeight: 1.6,
            color: "var(--text)",
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            padding: "6px 8px",
            userSelect: "all",
            wordBreak: "break-all",
          }}
        >
          {DINGTALK_DWS_INSTALL_COMMAND}
        </code>
        <MainViewGhostButton onClick={() => void copy()}>
          {copied ? t("Copied") : t("Copy")}
        </MainViewGhostButton>
      </div>
      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{t("dingtalk.installHint")}</div>
    </div>
  );
}

function AccountLine({
  corpName,
  userName,
  expiresAt,
}: {
  corpName: string | null;
  userName: string | null;
  expiresAt: string | null;
}) {
  const { t } = useI18n();
  const identity = [corpName, userName].filter((part) => part !== null).join(" · ");
  const expires = expiresAt === null ? null : Date.parse(expiresAt);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {identity !== "" && (
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{identity}</div>
      )}
      {expires !== null && !Number.isNaN(expires) && (
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {t("dingtalk.tokenExpiresAt", { at: new Date(expires).toLocaleString() })}
        </div>
      )}
    </div>
  );
}
