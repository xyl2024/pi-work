import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const SCANNED_ROOTS = ["app", "components", "lib", "hooks"];
const SOURCE_FILE = /\.(css|tsx?|jsx?|mjs)$/;

const RADIUS_DECLARATION = /(?:border-radius|borderRadius)\s*:\s*("[^"\n]*"|[^,;}\n]+)/g;
const TOKEN_ATOM = /var\(--(?:radius-[a-z-]+|panel-radius)\)|chatInputMetrics\.\w+|inherit|none|0/g;
const IDENTIFIER = /[A-Za-z_$][\w$.]*/g;
const SEPARATOR = /[\s,:"'?|&()=]+/g;
const ROUNDED_CLASS = /(?<![-\w.])rounded(?:-[^\s"'`]+)?(?!\s*[=<>+*/,;)\]])/g;
const TOKEN_ROUNDED_CLASS = "rounded-[var(--radius-";
const TOKENS_FILE = "app/globals.css";
const OUTER_CARD_FILES = [
  "components/app-shell/ShellLayout.tsx",
  "components/app-shell/AppShell.tsx",
  "components/sessions/SessionTabBar.tsx",
  "components/panels/right-bar/RightBarColumn.tsx",
];
const EDGE_CONTROL_RULES = [
  { file: "components/panels/right-bar/RightBarButton.module.css", rule: ".button" },
  { file: "components/ui/TabBar.module.css", rule: ".tab" },
];

function sourceFiles(dir: string): string[] {
  const abs = path.join(repoRoot, dir);
  const out: string[] = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const full = path.join(abs, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path.join(dir, entry.name)));
    else if (SOURCE_FILE.test(entry.name)) out.push(path.relative(repoRoot, full));
  }
  return out;
}

const sources = SCANNED_ROOTS.flatMap(sourceFiles).map((file) => ({
  file,
  text: readFileSync(path.join(repoRoot, file), "utf8"),
}));

function isTokenValue(value: string): boolean {
  const rest = value.replace(TOKEN_ATOM, "").replace(IDENTIFIER, "").replace(SEPARATOR, "");
  return rest === "";
}

function offendingRadiusValues(text: string): string[] {
  return [...text.matchAll(RADIUS_DECLARATION)]
    .map((match) => match[1].trim().replace(/^"|"$/g, ""))
    .filter((value) => !isTokenValue(value));
}

function offendingRoundedClasses(text: string): string[] {
  return [...text.matchAll(ROUNDED_CLASS)]
    .map((match) => match[0])
    .filter((cls) => !cls.startsWith(TOKEN_ROUNDED_CLASS));
}

describe("border radius lives in the token layer", () => {
  it("defines every radius step in one place", () => {
    const tokens = readFileSync(path.join(repoRoot, TOKENS_FILE), "utf8");
    const names = [...tokens.matchAll(/^\s*(--(?:panel-radius|radius-[a-z-]+)):/gm)].map((match) => match[1]);
    expect(names).toEqual([
      "--panel-radius",
      "--radius-xs",
      "--radius-sm",
      "--radius-md",
      "--radius-lg",
      "--radius-xl",
      "--radius-pill",
      "--radius-circle",
    ]);
  });

  it("draws the outer cards with the panel corner", () => {
    const shell = readFileSync(path.join(repoRoot, TOKENS_FILE), "utf8");
    expect(shell).toMatch(
      /\.sidebar-container,\s*\.right-panel-container\s*\{[^}]*border-radius: var\(--panel-radius\)/,
    );
    const unresolved = sources
      .filter(({ file }) => OUTER_CARD_FILES.includes(file))
      .filter(({ text }) => !text.includes("var(--panel-radius)"))
      .map(({ file }) => file);
    expect(unresolved).toEqual([]);
  });

  it("keeps the edge controls on the panel corner", () => {
    const offenders = EDGE_CONTROL_RULES.filter(({ file, rule }) => {
      const text = readFileSync(path.join(repoRoot, file), "utf8");
      const block = new RegExp(`\\${rule}\\s*\\{[^}]*\\}`).exec(text)?.[0] ?? "";
      return !block.includes("var(--panel-radius)");
    }).map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("keeps the panel corner squarer than the dialog step", () => {
    const tokens = readFileSync(path.join(repoRoot, TOKENS_FILE), "utf8");
    const px = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)px`).exec(tokens)?.[1]);
    expect(px("--panel-radius")).toBeLessThan(px("--radius-lg"));
  });

  it("writes no literal radius in stylesheets or inline styles", () => {
    const offenders = sources.flatMap(({ file, text }) =>
      offendingRadiusValues(text).map((value) => `${file}: ${value}`),
    );
    expect(offenders).toEqual([]);
  });

  it("writes no untokened rounded utility class", () => {
    const offenders = sources.flatMap(({ file, text }) =>
      offendingRoundedClasses(text).map((cls) => `${file}: ${cls}`),
    );
    expect(offenders).toEqual([]);
  });
});
