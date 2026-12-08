import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import manifestRoute from "../../app/manifest";

const manifest = manifestRoute();

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

function readSource(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function stringProperty(object: ts.ObjectLiteralExpression, name: string): string | null {
  const property = object.properties.find(
    (candidate): candidate is ts.PropertyAssignment =>
      ts.isPropertyAssignment(candidate) && candidate.name.getText() === name,
  );
  if (!property || !ts.isStringLiteralLike(property.initializer)) return null;
  return property.initializer.text;
}

function exportedObjectLiteral(relativePath: string, declarationName: string): ts.ObjectLiteralExpression {
  const file = ts.createSourceFile(
    relativePath,
    readSource(relativePath),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText() !== declarationName) continue;
      if (declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer)) {
        return declaration.initializer;
      }
    }
  }
  throw new Error(`${relativePath} 没有导出对象字面量 ${declarationName}`);
}

function themeColorEntries(): Array<{ media: string | null; color: string | null }> {
  const viewport = exportedObjectLiteral("app/layout.tsx", "viewport");
  const property = viewport.properties.find(
    (candidate): candidate is ts.PropertyAssignment =>
      ts.isPropertyAssignment(candidate) && candidate.name.getText() === "themeColor",
  );
  if (!property || !ts.isArrayLiteralExpression(property.initializer)) return [];
  return property.initializer.elements.filter(ts.isObjectLiteralExpression).map((element) => ({
    media: stringProperty(element, "media"),
    color: stringProperty(element, "color"),
  }));
}

function themeToken(themeClass: string, token: string): string | null {
  const css = readSource("app/globals.css");
  const block = css.split(`.${themeClass} {`)[1];
  if (!block) return null;
  const match = block.slice(0, block.indexOf("}")).match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
  return match ? match[1].toLowerCase() : null;
}

function landscapeBlock(): string {
  const css = readSource("app/globals.css");
  const start = css.indexOf("@media (orientation: landscape)");
  if (start < 0) return "";
  return css.slice(start, css.indexOf("\n}", start) + 2);
}

describe("根布局 viewport 声明", () => {
  it("声明视口适配与键盘行为", () => {
    const viewport = exportedObjectLiteral("app/layout.tsx", "viewport");

    expect(stringProperty(viewport, "width")).toBe("device-width");
    expect(stringProperty(viewport, "viewportFit")).toBe("cover");
    expect(stringProperty(viewport, "interactiveWidget")).toBe("resizes-content");
  });

  it("主题色按明暗主题给出不同值", () => {
    const entries = themeColorEntries();

    expect(entries.map((entry) => entry.media)).toEqual([
      "(prefers-color-scheme: light)",
      "(prefers-color-scheme: dark)",
    ]);
    expect(entries.map((entry) => entry.color)).toEqual([
      themeToken("theme-light", "--bg-app"),
      themeToken("theme-dark", "--bg-app"),
    ]);
  });

  it("保留原来的标题与描述", () => {
    const metadata = exportedObjectLiteral("app/layout.tsx", "metadata");

    expect(stringProperty(metadata, "title")).toBeTruthy();
    expect(stringProperty(metadata, "description")).toBeTruthy();
  });
});

describe("manifest 契约", () => {
  it("以独立窗口启动", () => {
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
  });

  it("颜色取自现有视觉 token", () => {
    const appBackgrounds = [
      themeToken("theme-light", "--bg-app"),
      themeToken("theme-dark", "--bg-app"),
    ];

    expect(appBackgrounds).not.toContain(null);
    expect(appBackgrounds).toContain(manifest.theme_color);
    expect(appBackgrounds).toContain(manifest.background_color);
  });

  it("图标引用仓库里真实存在的文件，且覆盖 192 与 512", () => {
    const icons = manifest.icons ?? [];
    const sizes = icons.map((icon) => icon.sizes);

    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    for (const icon of icons) {
      expect(icon.src).toBeTruthy();
      expect(existsSync(path.join(repoRoot, "public", icon.src!))).toBe(true);
    }
  });
});

describe("安全区变量", () => {
  it("顶部与底部安全区集中成自定义属性", () => {
    const css = readSource("app/globals.css");

    expect(css).toMatch(/--safe-top:\s*env\(safe-area-inset-top/);
    expect(css).toMatch(/--safe-bottom:\s*env\(safe-area-inset-bottom/);
  });

  it("左右安全区只在横屏生效", () => {
    const landscape = landscapeBlock();

    expect(landscape).toMatch(/--safe-inline:\s*max\(env\(safe-area-inset-left/);
    expect(landscape).toContain("env(safe-area-inset-right");
  });

  it("窄屏顶栏与底部工具条消费这些变量", () => {
    expect(readSource("components/app-shell/NarrowTopBar.tsx")).toContain("var(--safe-top)");
    expect(readSource("components/app-shell/NarrowBottomBar.tsx")).toContain("var(--safe-bottom)");
  });
});
