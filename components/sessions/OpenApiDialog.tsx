"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { copyText } from "@/lib/client/clipboard";
import {
  createOpenApiCredentialsStore,
  curlExample,
  openApiHttpAdapter,
  useOpenApiCredentialsState,
} from "@/lib/client/open-api-credentials-store";

const example = curlExample();

export function OpenApiDialog({
  cwd,
  onClose,
}: {
  cwd: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [store] = useState(() => createOpenApiCredentialsStore(openApiHttpAdapter));
  const state = useOpenApiCredentialsState(store);
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalEl(document.body);
  }, []);

  useEffect(() => {
    store.load(cwd);
  }, [store, cwd]);

  if (!portalEl) return null;

  const enabled = state.entry?.enabled === true;

  const copy = async (kind: "token" | "example", text: string) => {
    try {
      await copyText(text);
      store.markCopied(kind);
    } catch {
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Open API")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !state.busy) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !state.busy) {
          e.preventDefault();
          onClose();
        }
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          width: 480,
          maxWidth: "100%",
          boxShadow: "var(--elevation-prominent)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "14px 16px 10px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text)", flex: 1 }}>
            {t("Open API")}
          </span>
          <button
            aria-label={t("Close")}
            onClick={onClose}
            disabled={state.busy}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: 24, height: 24, padding: 0,
              background: "transparent", border: "none",
              color: "var(--text-muted)", cursor: "pointer", borderRadius: "var(--radius-sm)",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--bg-hover)"; e.currentTarget.style.color = "var(--text)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--text-muted)"; }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <line x1="3" y1="3" x2="9" y2="9" />
              <line x1="9" y1="3" x2="3" y2="9" />
            </svg>
          </button>
        </div>

        <div style={{ padding: "0 16px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ color: "var(--text-dim)", fontFamily: "var(--font-mono)", fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {cwd}
          </span>

          {state.phase === "error" && (
            <span style={{ color: "var(--error)", fontSize: 12 }}>{t("Something went wrong. Try again.")}</span>
          )}

          {!enabled ? (
            <>
              <span style={{ color: "var(--error)", fontSize: 12 }}>
                {t("Sessions run unattended with every permission granted; a leaked token lets the agent act freely on this machine.")}
              </span>
              <button
                type="button"
                disabled={state.busy}
                onClick={() => { void store.enable(); }}
                style={{
                  alignSelf: "flex-start",
                  padding: "7px 12px",
                  background: "transparent",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  color: "var(--text)",
                  cursor: state.busy ? "default" : "pointer",
                  fontSize: 12,
                }}
                onMouseEnter={(e) => { if (!state.busy) e.currentTarget.style.background = "var(--bg-hover)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              >
                {state.busy ? t("Loading...") : t("Enable and generate token")}
              </button>
            </>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <code
                  style={{
                    flex: 1, minWidth: 0,
                    fontFamily: "var(--font-mono)", fontSize: 11,
                    color: "var(--text)",
                    background: "var(--bg)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    padding: "6px 8px",
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                    userSelect: "all",
                  }}
                >
                  {state.entry?.token}
                </code>
                <SmallButton onClick={() => { void copy("token", state.entry?.token ?? ""); }}>
                  {state.copied === "token" ? t("Copied") : t("Copy")}
                </SmallButton>
                <SmallButton disabled={state.busy} onClick={() => { void store.reset(); }}>
                  {t("Reset token")}
                </SmallButton>
              </div>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                <pre
                  style={{
                    flex: 1, minWidth: 0, margin: 0,
                    fontFamily: "var(--font-mono)", fontSize: 11, lineHeight: 1.6,
                    color: "var(--text-muted)",
                    background: "var(--bg)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    padding: "8px 10px",
                    overflowX: "auto",
                    whiteSpace: "pre",
                  }}
                >{example}</pre>
                <SmallButton onClick={() => { void copy("example", example); }}>
                  {state.copied === "example" ? t("Copied") : t("Copy example")}
                </SmallButton>
              </div>
              <button
                type="button"
                disabled={state.busy}
                onClick={() => { void store.disable(); }}
                style={{
                  alignSelf: "flex-start",
                  padding: "5px 10px",
                  background: "transparent",
                  border: "none",
                  borderRadius: "var(--radius-sm)",
                  color: "var(--error)",
                  cursor: state.busy ? "default" : "pointer",
                  fontSize: 12,
                }}
                onMouseEnter={(e) => { if (!state.busy) e.currentTarget.style.background = "var(--bg-hover)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
              >
                {t("Disable")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    portalEl,
  );
}

function SmallButton({
  children,
  onClick,
  disabled = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        flexShrink: 0,
        padding: "6px 10px",
        background: hover && !disabled ? "var(--bg-hover)" : "transparent",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        color: disabled ? "var(--text-dim)" : "var(--text)",
        cursor: disabled ? "default" : "pointer",
        fontSize: 12,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  );
}
