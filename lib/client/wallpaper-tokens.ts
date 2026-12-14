export type WallpaperTheme = "light" | "dark";

export interface WallpaperSurfaceColors {
  workspace: string;
  rail: string;
}

export interface WallpaperFrostTokens {
  "--bg-app": string;
  "--surface-workspace": string;
  "--surface-rail": string;
  "--wallpaper-blur": string;
  "--wallpaper-overlay": string;
}

export const WALLPAPER_FROST = {
  blurBasePx: 2,
  blurRangePx: 26,
  overlayBase: 0.15,
  overlayRange: 0.35,
  alpha: {
    workspace: { range: 0.3, min: 0.6 },
    rail: { range: 0.32, min: 0.55 },
  },
} as const;

export const WALLPAPER_TOKEN_NAMES = [
  "--bg-app",
  "--surface-workspace",
  "--surface-rail",
  "--wallpaper-blur",
  "--wallpaper-overlay",
] as const;

function parseColor(color: string): [number, number, number] | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 3) {
      return [
        parseInt(digits[0] + digits[0], 16),
        parseInt(digits[1] + digits[1], 16),
        parseInt(digits[2] + digits[2], 16),
      ];
    }
    if (digits.length === 6 || digits.length === 8) {
      return [parseInt(digits.slice(0, 2), 16), parseInt(digits.slice(2, 4), 16), parseInt(digits.slice(4, 6), 16)];
    }
    return null;
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length >= 3) {
      const [r, g, b] = parts.slice(0, 3).map((part) => Number.parseFloat(part));
      if ([r, g, b].every((n) => Number.isFinite(n))) return [r, g, b];
    }
  }
  return null;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function wallpaperFrostTokens(
  intensity: number,
  theme: WallpaperTheme,
  colors: WallpaperSurfaceColors,
): WallpaperFrostTokens {
  const t = clamp01(intensity / 100);
  const blur = `${Math.round(WALLPAPER_FROST.blurBasePx + WALLPAPER_FROST.blurRangePx * t)}px`;
  const overlayAlpha = WALLPAPER_FROST.overlayBase + WALLPAPER_FROST.overlayRange * t;
  const overlay =
    theme === "dark" ? `rgba(0, 0, 0, ${overlayAlpha.toFixed(3)})` : `rgba(255, 255, 255, ${overlayAlpha.toFixed(3)})`;

  const translucent = (color: string, { range, min }: { range: number; min: number }): string => {
    const rgb = parseColor(color);
    if (!rgb) return color;
    const alpha = Math.max(min, 1 - range * t);
    return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
  };

  return {
    "--bg-app": "transparent",
    "--surface-workspace": translucent(colors.workspace, WALLPAPER_FROST.alpha.workspace),
    "--surface-rail": translucent(colors.rail, WALLPAPER_FROST.alpha.rail),
    "--wallpaper-blur": blur,
    "--wallpaper-overlay": overlay,
  };
}
