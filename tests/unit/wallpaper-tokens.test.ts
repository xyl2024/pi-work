import { describe, expect, it } from "vitest";
import { WALLPAPER_FROST, WALLPAPER_TOKEN_NAMES, wallpaperFrostTokens } from "@/lib/client/wallpaper-tokens";

describe("wallpaperFrostTokens", () => {
  const colors = { workspace: "#1e1e20", rail: "#2a2a2d" };

  it("scales blur linearly from the base", () => {
    expect(wallpaperFrostTokens(0, "dark", colors)["--wallpaper-blur"]).toBe(`${WALLPAPER_FROST.blurBasePx}px`);
    expect(wallpaperFrostTokens(100, "dark", colors)["--wallpaper-blur"]).toBe(
      `${WALLPAPER_FROST.blurBasePx + WALLPAPER_FROST.blurRangePx}px`,
    );
  });

  it("overlays black in dark theme and white in light theme", () => {
    const dark = wallpaperFrostTokens(100, "dark", colors)["--wallpaper-overlay"];
    const light = wallpaperFrostTokens(100, "light", colors)["--wallpaper-overlay"];
    expect(dark).toMatch(/^rgba\(0, 0, 0, /);
    expect(light).toMatch(/^rgba\(255, 255, 255, /);
    expect(dark).toBe(light.replace("255, 255, 255", "0, 0, 0"));
  });

  it("keeps a readability floor on translucent surfaces", () => {
    const tokens = wallpaperFrostTokens(100, "dark", colors);
    const alphaOf = (value: string) => Number(/rgba\([^)]+, ([0-9.]+)\)/.exec(value)![1]);
    expect(alphaOf(tokens["--surface-workspace"])).toBeGreaterThanOrEqual(WALLPAPER_FROST.alpha.workspace.min);
    expect(alphaOf(tokens["--surface-rail"])).toBeGreaterThanOrEqual(WALLPAPER_FROST.alpha.rail.min);
  });

  it("clears the shell surface so the layer shows through", () => {
    expect(wallpaperFrostTokens(70, "dark", colors)["--bg-app"]).toBe("transparent");
  });

  it("leaves dialogs out of the frost", () => {
    expect(WALLPAPER_TOKEN_NAMES as readonly string[]).not.toContain("--bg");
    expect(WALLPAPER_TOKEN_NAMES as readonly string[]).not.toContain("--bg-panel");
    expect(WALLPAPER_TOKEN_NAMES as readonly string[]).not.toContain("--bg-elevated");
  });

  it("returns the original color when it cannot be parsed", () => {
    const tokens = wallpaperFrostTokens(50, "dark", { workspace: "weird", rail: "also-weird" });
    expect(tokens["--surface-workspace"]).toBe("weird");
    expect(tokens["--surface-rail"]).toBe("also-weird");
  });

  it("reads rgb() and shorthand hex from computed styles", () => {
    const tokens = wallpaperFrostTokens(0, "light", { workspace: "#fff", rail: "rgb(255, 255, 255)" });
    expect(tokens["--surface-workspace"]).toBe("rgba(255, 255, 255, 1.000)");
    expect(tokens["--surface-rail"]).toBe("rgba(255, 255, 255, 1.000)");
  });
});
