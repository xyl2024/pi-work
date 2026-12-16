"use client";

import { useCallback, useEffect, useState, type FocusEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useToast } from "../../ui/Toast";
import { SectionTitle, SecretTextInput, Field } from "./form-fields";
import type { ApiKeyProvider } from "./types";
import styles from "./ApiKeyDetail.module.css";

export function ApiKeyDetail({ provider, onRefresh }: { provider: ApiKeyProvider; onRefresh: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setApiKey("");
    setError(null);
  }, [provider.id]);

  const handleSave = useCallback(async () => {
    if (!apiKey.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/api-key/${encodeURIComponent(provider.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      const d = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || d.error) {
        setError(d.error ?? `HTTP ${res.status}`);
        toast.show({ kind: "error", message: d.error ?? `HTTP ${res.status}` });
      } else {
        setApiKey("");
        onRefresh();
        toast.show({ kind: "success", message: t("API key saved") });
      }
    } catch (e) {
      setError(String(e));
      toast.show({ kind: "error", message: String(e) });
    } finally {
      setSaving(false);
    }
  }, [apiKey, provider.id, onRefresh, saving, t, toast]);

  const handleRemove = useCallback(async () => {
    setRemoving(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/api-key/${encodeURIComponent(provider.id)}`, { method: "DELETE" });
      const d = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || d.error) {
        setError(d.error ?? `HTTP ${res.status}`);
        toast.show({ kind: "error", message: d.error ?? `HTTP ${res.status}` });
      } else {
        onRefresh();
        toast.show({ kind: "success", message: t("API key removed") });
      }
    } catch (e) {
      setError(String(e));
      toast.show({ kind: "error", message: String(e) });
    } finally {
      setRemoving(false);
    }
  }, [provider.id, onRefresh, t, toast]);

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.parentElement?.contains(next)) return;
    void handleSave();
  };

  return (
    <div className={styles.detail}>
      <div className={styles.header}>
        <SectionTitle>{t("API Key")}</SectionTitle>
        <div className={styles.status} data-configured={provider.configured ? "true" : undefined}>
          <span className={styles.statusDot} />
          <span className={styles.statusText}>{provider.configured ? t("configured") : t("not configured")}</span>
        </div>
      </div>

      <p className={styles.description}>
        {provider.configured
          ? t("API key stored message")
          : t("Enter your {name} API key to enable {n} models.", {
              name: provider.displayName,
              n: provider.modelCount,
            })}
      </p>

      <Field label={t("API Key")}>
        <SecretTextInput
          value={apiKey}
          onChange={setApiKey}
          onBlur={handleBlur}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleSave();
          }}
          placeholder={provider.configured ? t("Enter new key to replace...") : "sk-..."}
          autoComplete="new-password"
          spellCheck={false}
          mono
        />
      </Field>

      {error && <p className={styles.error}>{error}</p>}

      {provider.configured && (
        <button type="button" className={styles.disconnect} onClick={handleRemove} disabled={removing}>
          {removing ? t("Removing...") : t("Disconnect")}
        </button>
      )}
    </div>
  );
}
