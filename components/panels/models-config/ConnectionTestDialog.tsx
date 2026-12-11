"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/hooks/useI18n";
import { copyText } from "@/lib/client/clipboard";
import type { ModelConnectionTestResult } from "@/lib/shared/model-connection-test";
import styles from "./ConnectionTestDialog.module.css";

export interface ConnectionTestTarget {
  provider: string;
  displayName: string;
  modelIds: string[];
}

export function ConnectionTestDialog({ target, onClose }: { target: ConnectionTestTarget; onClose: () => void }) {
  const { t } = useI18n();
  const [modelId, setModelId] = useState(target.modelIds[0] ?? "");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ModelConnectionTestResult | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPortalEl(document.body);
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const perform = async (id: string) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    setResult(null);
    setError("");
    setCopied(false);
    try {
      const response = await fetch("/api/models-config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: target.provider, modelId: id }),
        signal: abort.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = (await response.json()) as ModelConnectionTestResult;
      if (!abort.signal.aborted) setResult(data);
    } catch (e) {
      if (!abort.signal.aborted) setError(e instanceof Error ? e.message : t("Network error"));
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setRunning(false);
      }
    }
  };

  useEffect(() => {
    if (modelId) void perform(modelId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.provider]);

  const pickModel = (id: string) => {
    setModelId(id);
    if (id) void perform(id);
  };

  if (!portalEl) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Test connection")}
      className={styles.overlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.dialog} onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <span className={styles.title}>{t("Test connection")}</span>
          {target.modelIds.length > 1 ? (
            <select
              className={styles.modelSelect}
              value={modelId}
              onChange={(e) => pickModel(e.target.value)}
              aria-label={t("Model")}
            >
              {target.modelIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          ) : (
            <span className={styles.modelId}>{modelId}</span>
          )}
          <button type="button" className={styles.closeButton} aria-label={t("Cancel")} onClick={onClose}>
            ✕
          </button>
        </div>

        <div
          className={styles.statusArea}
          data-state={running ? "running" : result?.ok ? "ok" : result ? "fail" : "idle"}
        >
          {running && <span className={styles.statusText}>{t("Testing connection...")}</span>}
          {!running && result && (
            <span className={styles.statusText} data-ok={result.ok ? "true" : "false"}>
              {result.ok ? "✓" : "✕"} {t(result.ok ? "Connection successful" : "Connection failed")} ·{" "}
              {result.durationMs} ms
            </span>
          )}
          {!running && !result && error && (
            <span className={styles.statusText} data-ok="false">
              ✕ {t("Connection failed")}
            </span>
          )}
          {!running && !result && !error && <span className={styles.statusText}>{t("Test connection")}</span>}
          <button
            type="button"
            className={styles.retestButton}
            disabled={running || !modelId}
            onClick={() => {
              void perform(modelId);
            }}
          >
            {t("Retry")}
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.error}>
            {error}
          </div>
        )}
        {result && !result.ok && result.error && (
          <div role="alert" className={styles.error}>
            {result.error}
          </div>
        )}

        {result && (
          <details className={styles.diagnostics}>
            <summary className={styles.diagnosticsSummary}>{t("Connection diagnostics")}</summary>
            <div className={styles.diagnosticsHeader}>
              <button
                type="button"
                className={styles.retestButton}
                onClick={() => {
                  void copyText(JSON.stringify(result, null, 2))
                    .then(() => setCopied(true))
                    .catch(() => setError(t("Network error")));
                }}
              >
                {t(copied ? "Copied" : "Copy")}
              </button>
              {result.truncated && <span className={styles.hint}>{t("Diagnostics truncated")}</span>}
            </div>
            <pre className={styles.diagnosticsBody}>
              {JSON.stringify(
                {
                  ok: result.ok,
                  durationMs: result.durationMs,
                  firstEventMs: result.firstEventMs,
                  error: result.error,
                },
                null,
                2,
              )}
              {"\n\n"}
              {result.diagnostics}
            </pre>
          </details>
        )}
      </div>
    </div>,
    portalEl,
  );
}
