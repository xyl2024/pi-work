"use client";

import { useEffect } from "react";
import { useSettings } from "@/hooks/settingsStore";
import { useTheme } from "@/hooks/useTheme";
import { WALLPAPER_TOKEN_NAMES, wallpaperFrostTokens } from "@/lib/client/wallpaper-tokens";
import styles from "./WallpaperLayer.module.css";

export function WallpaperLayer() {
  const config = useSettings();
  const { preset } = useTheme();
  const wallpaper = config?.wallpaper;
  const active = wallpaper?.active ?? null;
  const intensity = wallpaper?.intensity ?? 0;
  const on = Boolean(active) && intensity > 0;

  useEffect(() => {
    const root = document.documentElement;
    if (!on || !active) {
      delete root.dataset.wallpaper;
      for (const name of WALLPAPER_TOKEN_NAMES) root.style.removeProperty(name);
      root.style.removeProperty("--wallpaper-image");
      return;
    }
    root.dataset.wallpaper = active;
    root.style.setProperty("--wallpaper-image", `url(/api/wallpaper?id=${encodeURIComponent(active)})`);
    const style = getComputedStyle(root);
    const tokens = wallpaperFrostTokens(intensity, preset, {
      workspace: style.getPropertyValue("--bg").trim(),
      rail: style.getPropertyValue("--bg-panel").trim(),
    });
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  }, [on, active, intensity, preset]);

  if (!on) return null;
  return <div className={styles.layer} key={active ?? ""} aria-hidden="true" />;
}
