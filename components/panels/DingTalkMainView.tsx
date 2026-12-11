"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { usePanelEscapeGuard } from "@/hooks/usePanelEscapeGuard";
import { copyText } from "@/lib/client/clipboard";
import { MainViewBackProvider } from "@/components/panels/MainViewBackButton";
import { MainViewContainer } from "@/components/main-view/MainViewContainer";
import {
  MainViewDangerTextButton,
  MainViewGhostButton,
  MainViewPrimaryButton,
} from "@/components/main-view/MainViewButtons";
import { MainViewSelect } from "@/components/main-view/MainViewSelect";
import { MainViewHeader } from "@/components/main-view/MainViewHeader";
import { MainViewState } from "@/components/main-view/MainViewState";
import {
  cancelDingTalkLogin,
  openDingTalk,
  reloadDingTalkStatus,
  signInToDingTalk,
  signOutOfDingTalk,
  switchDingTalkProfile,
  useDingTalkPanel,
  type DingTalkLoginState,
} from "@/lib/client/dingtalk-panel";
import { selectMainViewContentPhase } from "@/lib/shared/main-view-list-state";
import { selectDingTalkLoginDisplay } from "@/lib/shared/dingtalk-login";
import {
  DINGTALK_DWS_INSTALL_COMMAND,
  dingtalkActionErrorKey,
  dingtalkAuthLabelKey,
  dingtalkProfileLabel,
  dingtalkTokenLabelKey,
  type DingTalkAuthSnapshot,
  type DingTalkAuthStatus,
  type DingTalkDwsVersion,
  type DingTalkProfileOverview,
} from "@/lib/shared/dingtalk-auth";

const MUTED = { fontSize: 12, color: "var(--text-muted)" } as const;

const SHELL = {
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
} as const;

interface Entry {
  label: string;
  run: () => void;
}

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
          {phase === "ready" && view.status !== null && (
            <AuthStatus
              status={view.status}
              profiles={view.profiles}
              login={view.login}
              acting={view.acting}
              actionError={view.actionError}
              actionDetail={view.actionDetail}
            />
          )}
        </div>
      </MainViewContainer>
    </MainViewBackProvider>
  );
}

function AuthStatus({
  status,
  profiles,
  login,
  acting,
  actionError,
  actionDetail,
}: {
  status: DingTalkAuthSnapshot;
  profiles: DingTalkProfileOverview | null;
  login: DingTalkLoginState;
  acting: boolean;
  actionError: string | null;
  actionDetail: string | null;
}) {
  const { t } = useI18n();

  return (
    <>
      <div style={{ fontSize: 13, color: "var(--text)" }}>
        {t(dingtalkAuthLabelKey(status.phase))}
      </div>
      {status.phase === "not-installed" && <InstallCommand />}
      {status.phase === "signed-out" && (
        <>
          {login.pending || login.phase === "failed" ? (
            <LoginFlow login={login} acting={acting} />
          ) : (
            <Actions
              primary={{ label: t("Sign in"), run: () => void signInToDingTalk() }}
              acting={acting}
              actionError={actionError}
              actionDetail={actionDetail}
            />
          )}
          <div style={MUTED}>{t("dingtalk.cliAccess")}</div>
        </>
      )}
      {status.phase === "signed-in" && status.account !== null && (
        <>
          <AccountLine
            corpName={status.account.corpName}
            userName={status.account.userName}
            expiresAt={status.account.expiresAt}
          />
          {status.tokenExpired && (
            <div style={{ fontSize: 12, color: "var(--warning)" }}>
              {t(dingtalkTokenLabelKey("expired"))}
            </div>
          )}
          <IdentityPicker profiles={profiles} />
          <Actions
            primary={{ label: t("Sign in again"), run: () => void signInToDingTalk() }}
            danger={{ label: t("Sign out"), run: () => void signOutOfDingTalk() }}
            acting={acting}
            actionError={actionError}
            actionDetail={actionDetail}
          />
          <div style={MUTED}>{t("dingtalk.logoutScope")}</div>
        </>
      )}
      {status.phase === "unreadable" && (
        <>
          <UnreadableDetail status={status} />
          <div style={MUTED}>{t("dingtalk.cliAccess")}</div>
        </>
      )}
      {status.version.outdated && <OutdatedVersion version={status.version} />}
      <div style={MUTED}>{t("dingtalk.sendOnly")}</div>
    </>
  );
}

function LoginFlow({ login, acting }: { login: DingTalkLoginState; acting: boolean }) {
  const { t } = useI18n();
  const display = selectDingTalkLoginDisplay(login.output);
  const code = login.exitCode === null ? "?" : String(login.exitCode);

  if (!login.pending) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 12, color: "var(--warning)" }}>
          {t("dingtalk.loginFailed", { code })}
        </div>
        {login.detail !== null && <pre style={SHELL}>{login.detail}</pre>}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <MainViewPrimaryButton onClick={() => void signInToDingTalk()} disabled={acting}>
            {t("Sign in again")}
          </MainViewPrimaryButton>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={MUTED}>{t("dingtalk.loginWaiting")}</div>
      {display.code !== null && (
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={MUTED}>{t("dingtalk.loginCode")}</span>
          <code
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 18,
              letterSpacing: 1,
              color: "var(--text)",
              userSelect: "all",
            }}
          >
            {display.code}
          </code>
        </div>
      )}
      {display.url !== null && (
        <a href={display.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
          {t("dingtalk.loginOpenLink")}
        </a>
      )}
      {login.output.trim() !== "" && (
        <pre data-dingtalk-log style={SHELL}>
          {login.output}
        </pre>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <MainViewGhostButton onClick={cancelDingTalkLogin}>
          {t("dingtalk.loginCancel")}
        </MainViewGhostButton>
      </div>
    </div>
  );
}

function IdentityPicker({ profiles }: { profiles: DingTalkProfileOverview | null }) {
  const { t } = useI18n();
  if (profiles === null) return null;
  if (profiles.error !== null) return <div style={MUTED}>{t("dingtalk.profileUnreadable")}</div>;
  if (profiles.currentId === null || profiles.profiles.length < 2) return null;

  return (
    <MainViewSelect
      label={t("Organization identity")}
      value={profiles.currentId}
      options={profiles.profiles.map((profile) => ({
        value: profile.id,
        label: dingtalkProfileLabel(profile),
      }))}
      onChange={(id) => void switchDingTalkProfile(id)}
    />
  );
}

function Actions({
  primary,
  danger,
  acting,
  actionError,
  actionDetail,
}: {
  primary: Entry;
  danger?: Entry;
  acting: boolean;
  actionError: string | null;
  actionDetail: string | null;
}) {
  const { t } = useI18n();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <MainViewPrimaryButton onClick={primary.run} disabled={acting}>
          {primary.label}
        </MainViewPrimaryButton>
        {danger !== undefined && (
          <MainViewDangerTextButton onClick={danger.run} disabled={acting}>
            {danger.label}
          </MainViewDangerTextButton>
        )}
      </div>
      {actionError !== null && (
        <div style={MUTED}>{t(dingtalkActionErrorKey(actionError))}</div>
      )}
      {actionDetail !== null && <pre style={SHELL}>{actionDetail}</pre>}
    </div>
  );
}

function UnreadableDetail({ status }: { status: DingTalkAuthStatus }) {
  const { t } = useI18n();

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={MUTED}>{t("dingtalk.unreadableHint")}</div>
      <pre style={SHELL}>
        {[status.reason, status.detail].filter((line) => line !== null).join("\n")}
      </pre>
    </div>
  );
}

function OutdatedVersion({ version }: { version: DingTalkDwsVersion }) {
  const { t } = useI18n();
  if (version.current === null) return null;

  return (
    <div style={MUTED}>
      {t("dingtalk.dwsOutdated", { current: version.current, required: version.required })}
    </div>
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
      <div style={MUTED}>{t("dingtalk.installHint")}</div>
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
      {identity !== "" && <div style={MUTED}>{identity}</div>}
      {expires !== null && !Number.isNaN(expires) && (
        <div style={MUTED}>
          {t("dingtalk.tokenExpiresAt", { at: new Date(expires).toLocaleString() })}
        </div>
      )}
    </div>
  );
}
