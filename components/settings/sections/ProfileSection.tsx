"use client";

import { useState, useEffect, useCallback, useRef, type ChangeEvent } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useTransientFlag } from "@/hooks/useTransientFlag";
import { useToast } from "@/components/ui/Toast";
import { SmartImage } from "@/components/ui/SmartImage";
import { SaveButton, UnsavedHint } from "../staged-save";
import { DangerButton, SecondaryButton, TextInput } from "../controls";
import { SettingsGroup, SettingsRow } from "../rows";
import type { DirtyReporter } from "../use-unsaved-changes";

const SUPPORTED_AVATAR_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/svg+xml",
  "image/x-icon",
  "image/avif",
];
const AVATAR_ACCEPT = SUPPORTED_AVATAR_TYPES.join(",");

export function ProfileSection({
  onProfileSaved,
  onDirtyChange,
}: {
  onProfileSaved?: () => void;
  onDirtyChange?: DirtyReporter;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [profileUsername, setProfileUsername] = useState<string>("");
  const [originalUsername, setOriginalUsername] = useState<string>("");
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [avatarAttempt, setAvatarAttempt] = useState(0);
  const [hasAvatar, setHasAvatar] = useState(false);
  const [profileSavedOk, flashProfileSavedOk] = useTransientFlag();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/profile");
        if (!res.ok) {
          if (!cancelled) setProfileUsername("");
          return;
        }
        const data = (await res.json()) as { username: string | null };
        if (cancelled) return;
        setProfileUsername(data.username ?? "");
        setOriginalUsername(data.username ?? "");
      } catch {
        if (!cancelled) setProfileUsername("");
      } finally {
        if (!cancelled) setProfileLoading(false);
      }
    };
    void load();
    fetch("/api/profile/avatar", { method: "GET", cache: "no-store" })
      .then((r) => {
        if (!cancelled) setHasAvatar(r.ok);
        if (r.ok) void r.arrayBuffer();
        else void r.text();
      })
      .catch(() => {
        if (!cancelled) setHasAvatar(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const profileDirty = profileUsername.trim() !== originalUsername || avatarRemoved;
  const profileCanSave = profileDirty && !profileSaving && !profileSavedOk;

  useEffect(() => {
    onDirtyChange?.("profile", profileDirty);
  }, [profileDirty, onDirtyChange]);

  const handleProfileSave = useCallback(async () => {
    setProfileSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: profileUsername.trim() === "" ? null : profileUsername.trim() }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { username: string | null };
      const saved = data.username ?? "";
      setProfileUsername(saved);
      setOriginalUsername(saved);
      if (avatarRemoved) {
        setAvatarRemoved(false);
        setHasAvatar(false);
      }
      flashProfileSavedOk();
      onProfileSaved?.();
      toast.show({ kind: "success", message: t("Settings saved") });
    } catch (e) {
      toast.show({ kind: "error", message: e instanceof Error && e.message ? e.message : t("Failed to save profile") });
    } finally {
      setProfileSaving(false);
    }
  }, [profileUsername, avatarRemoved, onProfileSaved, t, toast, flashProfileSavedOk]);

  const handleAvatarFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      if (!SUPPORTED_AVATAR_TYPES.includes(file.type)) {
        toast.show({ kind: "error", message: t("Unsupported image type") });
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.show({ kind: "error", message: t("File too large (max 5MB)") });
        return;
      }
      const form = new FormData();
      form.append("file", file);
      try {
        const res = await fetch("/api/profile/avatar", { method: "POST", body: form });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? `HTTP ${res.status}`);
        }
        setHasAvatar(true);
        setAvatarAttempt((n) => n + 1);
        setAvatarRemoved(false);
        onProfileSaved?.();
        toast.show({ kind: "success", message: t("Avatar uploaded") });
      } catch (err) {
        toast.show({
          kind: "error",
          message: err instanceof Error && err.message ? err.message : t("Failed to upload avatar"),
        });
      }
    },
    [onProfileSaved, t, toast],
  );

  const handleAvatarRemove = useCallback(async () => {
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHasAvatar(false);
      setAvatarRemoved(true);
      setAvatarAttempt((n) => n + 1);
      onProfileSaved?.();
      toast.show({ kind: "success", message: t("Avatar removed") });
    } catch (err) {
      toast.show({
        kind: "error",
        message: err instanceof Error && err.message ? err.message : t("Failed to remove avatar"),
      });
    }
  }, [onProfileSaved, t, toast]);

  return (
    <SettingsGroup
      action={
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <UnsavedHint show={profileDirty} />
          <SaveButton
            canSave={profileCanSave}
            saving={profileSaving}
            saved={profileSavedOk}
            onClick={handleProfileSave}
          />
        </div>
      }
    >
      <SettingsRow
        title={t("Avatar")}
        description={t("Avatar and display name shown at the bottom of the sidebar.")}
        stacked
      >
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <div
            style={{
              width: 64,
              height: 64,
              flexShrink: 0,
              borderRadius: "var(--radius-circle)",
              overflow: "hidden",
              background: "var(--bg-panel)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px solid var(--border)",
              position: "relative",
            }}
          >
            {hasAvatar && !avatarRemoved ? (
              <SmartImage
                key={`preview-${avatarAttempt}`}
                src={`/api/profile/avatar?k=${avatarAttempt}`}
                alt=""
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                onError={() => setHasAvatar(false)}
              />
            ) : (
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ color: "var(--text-muted)" }}
              >
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            )}
          </div>

          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept={AVATAR_ACCEPT}
              onChange={handleAvatarFileChange}
              style={{ display: "none" }}
            />
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <SecondaryButton onClick={() => fileInputRef.current?.click()}>
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                {t("Upload avatar")}
              </SecondaryButton>
              {hasAvatar && !avatarRemoved && (
                <DangerButton onClick={handleAvatarRemove}>{t("Remove avatar")}</DangerButton>
              )}
            </div>
            <span style={{ fontSize: 11, color: "var(--text-dim)", lineHeight: 1.4 }}>
              {t("Common image types · up to 5MB")}
            </span>
          </div>
        </div>
      </SettingsRow>

      <SettingsRow title={t("Username")}>
        <div style={{ width: 240 }}>
          <TextInput
            placeholder={t("Your display name")}
            value={profileUsername}
            onChange={setProfileUsername}
            disabled={profileLoading}
            maxLength={64}
          />
        </div>
      </SettingsRow>
    </SettingsGroup>
  );
}
