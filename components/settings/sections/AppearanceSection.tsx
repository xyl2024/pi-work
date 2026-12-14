"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { setSettings } from "@/hooks/settingsStore";
import { useToast } from "@/components/ui/Toast";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { WALLPAPER_INTENSITY, WALLPAPER_UPLOAD_ACCEPTED_TYPES } from "@/lib/shared/config-types";
import { processWallpaperFile } from "@/lib/client/wallpaper-image";
import { useTheme, type ThemePreset } from "@/hooks/useTheme";
import { ICONS } from "@/components/ui/icons";
import { SecondaryButton, SegmentedControl } from "../controls";
import { SettingsGroup, SettingsRow } from "../rows";
import styles from "./AppearanceSection.module.css";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: ICONS.sun },
  { value: "dark", label: "Dark", icon: ICONS.moon },
] as const;

const LOCALE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "zh", label: "Chinese" },
] as const;

const AGENT_LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "zh", label: "Chinese" },
] as const;

export function AppearanceSection({
  config,
  apply,
}: {
  config: PiWorkConfig;
  apply: (computeNext: (prev: PiWorkConfig) => PiWorkConfig) => Promise<boolean>;
}) {
  const { t, locale, setLocale } = useI18n();
  const { preset, setPreset } = useTheme();
  const toast = useToast();
  const agentLanguage = config.agent_language.language;
  const wallpaper = config.wallpaper;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [frost, setFrost] = useState(wallpaper.intensity);

  useEffect(() => {
    setFrost(wallpaper.intensity);
  }, [wallpaper.intensity]);

  const chooseImage = async (file: File) => {
    setUploading(true);
    try {
      const blob = await processWallpaperFile(file);
      const form = new FormData();
      form.append("file", new File([blob], "wallpaper.webp", { type: "image/webp" }));
      const res = await fetch("/api/wallpaper", { method: "POST", body: form });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { id: string };
      setSettings({
        ...config,
        wallpaper: { ...config.wallpaper, images: [...config.wallpaper.images, data.id], active: data.id },
      });
    } catch (e) {
      toast.show({
        kind: "error",
        message: e instanceof Error && e.message ? e.message : t("Failed to set wallpaper"),
      });
    } finally {
      setUploading(false);
    }
  };

  const selectImage = (id: string) => {
    if (id === wallpaper.active) return;
    void apply((prev) => ({ ...prev, wallpaper: { ...prev.wallpaper, active: id } }));
  };

  const removeImage = async (id: string) => {
    try {
      const res = await fetch(`/api/wallpaper?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { active: string | null };
      setSettings({
        ...config,
        wallpaper: {
          ...config.wallpaper,
          images: config.wallpaper.images.filter((image) => image !== id),
          active: config.wallpaper.active === id ? data.active : config.wallpaper.active,
        },
      });
    } catch (e) {
      toast.show({
        kind: "error",
        message: e instanceof Error && e.message ? e.message : t("Failed to remove wallpaper"),
      });
    }
  };

  const commitFrost = () => {
    if (frost === wallpaper.intensity) return;
    void apply((prev) => ({
      ...prev,
      wallpaper: { ...prev.wallpaper, intensity: frost },
    }));
  };

  return (
    <>
      <SettingsGroup title={t("Theme")}>
        <div className={styles.cards} role="radiogroup" aria-label={t("Theme")}>
          {THEME_OPTIONS.map((option) => {
            const active = option.value === preset;
            const Icon = option.icon;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={(event) => setPreset(option.value as ThemePreset, { x: event.clientX, y: event.clientY })}
                className={[styles.card, active ? styles.cardActive : ""].filter(Boolean).join(" ")}
              >
                <span className={styles.cardIcon}>
                  <Icon size={18} />
                </span>
                {t(option.label)}
              </button>
            );
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("Wallpaper")}>
        <input
          ref={fileInputRef}
          type="file"
          accept={WALLPAPER_UPLOAD_ACCEPTED_TYPES.join(",")}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void chooseImage(file);
          }}
        />
        <SettingsRow title={t("Background image")}>
          <SecondaryButton onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            {t("Add image")}
          </SecondaryButton>
        </SettingsRow>
        {wallpaper.images.length > 0 ? (
          <>
            <div className={styles.wallpaperGrid} role="radiogroup" aria-label={t("Background image")}>
              {wallpaper.images.map((id) => {
                const active = id === wallpaper.active;
                const thumb = (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/wallpaper?id=${encodeURIComponent(id)}`} alt="" className={styles.thumbImage} />
                );
                return (
                  <div key={id} className={[styles.thumb, active ? styles.thumbActive : ""].filter(Boolean).join(" ")}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={t("Background image")}
                      onClick={() => selectImage(id)}
                      className={styles.thumbPick}
                    >
                      {thumb}
                    </button>
                    <button
                      type="button"
                      aria-label={t("Remove image")}
                      onClick={() => void removeImage(id)}
                      className={styles.thumbRemove}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
            <SettingsRow title={t("Frost intensity")}>
              <div className={styles.sliderRow}>
                <input
                  type="range"
                  min={WALLPAPER_INTENSITY.min}
                  max={WALLPAPER_INTENSITY.max}
                  step={1}
                  value={frost}
                  onChange={(event) => setFrost(Number(event.target.value))}
                  onPointerUp={commitFrost}
                  onBlur={commitFrost}
                  onKeyUp={commitFrost}
                  className={styles.slider}
                />
                <span className={styles.sliderValue}>{frost}</span>
              </div>
            </SettingsRow>
          </>
        ) : null}
      </SettingsGroup>

      <SettingsGroup title={t("Language")}>
        <SettingsRow title={t("Interface language")} description={t("Language of the interface.")}>
          <SegmentedControl
            value={locale}
            onChange={(next) => setLocale(next as typeof locale)}
            options={LOCALE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.label),
            }))}
            ariaLabel={t("Interface language")}
          />
        </SettingsRow>
        <SettingsRow
          title={t("Agent language")}
          description={t(
            "Language of the agent's system prompt. New sessions apply it; running sessions are not affected.",
          )}
        >
          <SegmentedControl
            value={agentLanguage}
            onChange={(next) => {
              void apply((prev) => ({
                ...prev,
                agent_language: { language: next as "en" | "zh" },
              }));
            }}
            options={AGENT_LANGUAGE_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.label),
            }))}
            ariaLabel={t("Agent language")}
          />
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
