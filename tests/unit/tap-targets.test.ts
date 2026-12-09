import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { HIT_TARGET_MIN_PX } from "@/lib/shared/hit-target";
import { SHELL_DESKTOP_MEDIA, SHELL_NARROW_MEDIA } from "@/lib/shared/shell-layout";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

const HIT_ATTRIBUTE = "data-hit";
const SURFACE_ATTRIBUTE = "data-hit-surface";
const HIT_MINIMUM = `${HIT_TARGET_MIN_PX}px`;
const NARROW_MEDIA = SHELL_NARROW_MEDIA;
const CLICK_ROLES = new Set(["button", "menuitem"]);

const NARROW_SURFACES = [
  "components/app-shell/AppShell.tsx",
  "components/app-shell/NarrowBottomBar.tsx",
  "components/app-shell/NarrowTopBar.tsx",
  "components/chat/ChatInput.tsx",
  "components/chat/ComposerPicker.tsx",
  "components/chat/MoreMenu.tsx",
  "components/chat/ThinkingPicker.tsx",
  "components/chat/chat-input/BottomToolbar.tsx",
  "components/chat/chat-input/VoiceInputButton.tsx",
  "components/main-view/MainViewButtons.tsx",
  "components/main-view/MainViewChip.tsx",
  "components/main-view/MainViewDangerIconButton.tsx",
  "components/main-view/MainViewHeader.tsx",
  "components/main-view/MainViewListRow.tsx",
  "components/main-view/MainViewSaveBar.tsx",
  "components/main-view/MainViewState.tsx",
  "components/sessions/SessionItem.tsx",
  "components/sessions/SessionSidebar.tsx",
  "components/ui/ContextMenu.tsx",
  "components/ui/IconButton.tsx",
  "components/ui/RefreshIconButton.tsx",
  "components/ui/SidebarSection.tsx",
  "components/ui/TabBar.tsx",
];

type UnmarkedTapTarget = { line: number; tag: string; surface: string };

type JsxAttributes = ts.JsxAttributes | ts.JsxOpeningElement["attributes"];

function hasAttribute(attributes: JsxAttributes, name: string): boolean {
  return attributes.properties.some(
    (property) => ts.isJsxAttribute(property) && property.name.getText() === name,
  );
}

function stringAttribute(attributes: JsxAttributes, name: string): string | null {
  const property = attributes.properties.find(
    (candidate): candidate is ts.JsxAttribute =>
      ts.isJsxAttribute(candidate) && candidate.name.getText() === name,
  );
  const initializer = property?.initializer;
  return initializer && ts.isStringLiteral(initializer) ? initializer.text : null;
}

function isClickable(tag: string, attributes: JsxAttributes): boolean {
  if (tag === "button") return true;
  if (hasAttribute(attributes, "onClick")) return true;
  const role = stringAttribute(attributes, "role");
  return role !== null && CLICK_ROLES.has(role);
}

function openingOf(node: ts.JsxElement | ts.JsxSelfClosingElement): ts.JsxOpeningElement | ts.JsxSelfClosingElement {
  return ts.isJsxElement(node) ? node.openingElement : node;
}

function childrenOf(node: ts.JsxElement | ts.JsxSelfClosingElement): readonly ts.Node[] {
  return ts.isJsxElement(node) ? node.children : [];
}

function jsxRootsIn(body: ts.Node): ts.Node[] {
  const roots: ts.Node[] = [];
  const walk = (node: ts.Node, insideJsx: boolean): void => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (!insideJsx) roots.push(node);
      for (const child of childrenOf(node)) walk(child, true);
      return;
    }
    ts.forEachChild(node, (child) => walk(child, insideJsx));
  };
  walk(body, false);
  return roots;
}

function localComponentsIn(file: ts.SourceFile): Map<string, ts.Node[]> {
  const components = new Map<string, ts.Node[]>();
  const record = (name: string, body: ts.Node | undefined): void => {
    if (!body || !/^[A-Z]/.test(name)) return;
    const roots = jsxRootsIn(body);
    if (roots.length > 0) components.set(name, roots);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name) record(node.name.text, node.body);
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      record(node.name.text, node.initializer.body);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return components;
}

function unmarkedTapTargetsIn(source: string): UnmarkedTapTarget[] {
  const file = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const components = localComponentsIn(file);
  const offenders: UnmarkedTapTarget[] = [];

  const visit = (node: ts.Node, surface: string | null, covered: boolean, expanding: Set<string>): void => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = openingOf(node);
      const tag = opening.tagName.getText();
      const attributes = opening.attributes;
      const nextSurface = hasAttribute(attributes, SURFACE_ATTRIBUTE) ? tag : surface;
      const nextCovered = covered || hasAttribute(attributes, HIT_ATTRIBUTE);
      if (nextSurface !== null && !nextCovered && /^[a-z]/.test(tag) && isClickable(tag, attributes)) {
        offenders.push({
          line: file.getLineAndCharacterOfPosition(opening.getStart()).line + 1,
          tag,
          surface: nextSurface,
        });
      }
      if (nextSurface !== null && !nextCovered && components.has(tag) && !expanding.has(tag)) {
        const nextExpanding = new Set(expanding).add(tag);
        for (const root of components.get(tag) ?? []) visit(root, nextSurface, false, nextExpanding);
      }
      for (const property of attributes.properties) {
        if (ts.isJsxAttribute(property) && property.initializer) {
          visit(property.initializer, nextSurface, nextCovered, expanding);
        }
      }
      for (const child of childrenOf(node)) visit(child, nextSurface, nextCovered, expanding);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, surface, covered, expanding));
  };

  visit(file, null, false, new Set());
  return offenders;
}

function surfacelessFiles(source: string): boolean {
  const file = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (hasAttribute(openingOf(node).attributes, SURFACE_ATTRIBUTE)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

type CssBlock = { condition: string; body: string };

function mediaBlocksIn(css: string): CssBlock[] {
  const blocks: CssBlock[] = [];
  let index = 0;
  while (index < css.length) {
    const at = css.indexOf("@media", index);
    if (at < 0) break;
    const open = css.indexOf("{", at);
    if (open < 0) break;
    let depth = 0;
    let close = open;
    for (; close < css.length; close += 1) {
      if (css[close] === "{") depth += 1;
      if (css[close] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    blocks.push({
      condition: css.slice(at + "@media".length, open).trim(),
      body: css.slice(open + 1, close),
    });
    index = close + 1;
  }
  return blocks;
}

function outsideMediaBlocks(css: string): string {
  let result = "";
  let index = 0;
  while (index < css.length) {
    const at = css.indexOf("@media", index);
    if (at < 0) {
      result += css.slice(index);
      break;
    }
    result += css.slice(index, at);
    const open = css.indexOf("{", at);
    if (open < 0) break;
    let depth = 0;
    let close = open;
    for (; close < css.length; close += 1) {
      if (css[close] === "{") depth += 1;
      if (css[close] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    index = close + 1;
  }
  return result;
}

function narrowBlocksIn(css: string): CssBlock[] {
  return mediaBlocksIn(css).filter((block) => block.condition === NARROW_MEDIA);
}

function blockContaining(css: string, needle: string): CssBlock | undefined {
  return mediaBlocksIn(css).find((block) => block.body.includes(needle));
}

describe("unmarkedTapTargetsIn", () => {
  it("reports clickable elements inside a surface that carry no hit marker", () => {
    const source = [
      "export function View() {",
      "  return (",
      "    <div data-hit-surface>",
      '      <button aria-label="Close">x</button>',
      "      <div onClick={() => open()} />",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(unmarkedTapTargetsIn(source)).toEqual([
      { line: 4, tag: "button", surface: "div" },
      { line: 5, tag: "div", surface: "div" },
    ]);
  });

  it("accepts marked elements and their descendants", () => {
    const source = [
      "export function View() {",
      "  return (",
      "    <div data-hit-surface>",
      '      <button data-hit aria-label="Close">x</button>',
      '      <div data-hit onClick={() => open()}>',
      '        <span data-hit>label</span>',
      "      </div>",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(unmarkedTapTargetsIn(source)).toEqual([]);
  });

  it("follows local components rendered inside a surface", () => {
    const source = [
      "function RowButton({ onClick }: { onClick: () => void }) {",
      "  return <button onClick={onClick}>row</button>;",
      "}",
      "export function View() {",
      "  return (",
      "    <div data-hit-surface>",
      "      <RowButton onClick={() => open()} />",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(unmarkedTapTargetsIn(source)).toEqual([{ line: 2, tag: "button", surface: "div" }]);
  });

  it("ignores clickable elements outside a surface and component tags", () => {
    const source = [
      "export function View() {",
      "  return (",
      "    <div>",
      "      <button>desktop only</button>",
      "      <PanelBody onOpen={() => open()} />",
      "      <div data-hit-surface>",
      '        <button role="menuitem" data-hit>item</button>',
      "      </div>",
      "    </div>",
      "  );",
      "}",
    ].join("\n");

    expect(unmarkedTapTargetsIn(source)).toEqual([]);
  });
});

describe("narrow surfaces", () => {
  it("declare a hit surface in every listed file", () => {
    const offenders = NARROW_SURFACES.filter(
      (file) => !surfacelessFiles(readFileSync(path.join(repoRoot, file), "utf8")),
    );

    expect(offenders).toEqual([]);
  });

  it("mark every clickable element they render", () => {
    const offenders: string[] = [];

    for (const file of NARROW_SURFACES) {
      const source = readFileSync(path.join(repoRoot, file), "utf8");
      for (const target of unmarkedTapTargetsIn(source)) {
        offenders.push(`${file}:${target.line} <${target.tag}> in <${target.surface} ${SURFACE_ATTRIBUTE}>`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it("are tracked by the source tree", () => {
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: repoRoot, encoding: "utf8" }).split("\0");

    expect(tracked.filter((file) => NARROW_SURFACES.includes(file)).sort()).toEqual(NARROW_SURFACES.toSorted());
  });
});

describe("hit target styling", () => {
  const css = readFileSync(path.join(repoRoot, "app/globals.css"), "utf8");

  it("declares a 44px minimum hit token", () => {
    expect(css).toMatch(new RegExp(`--hit-min:\\s*${HIT_MINIMUM}`));
  });

  it("expands marked elements only inside the narrow media query", () => {
    const hit = blockContaining(css, `[${HIT_ATTRIBUTE}]::after`);

    expect(hit?.condition).toBe(NARROW_MEDIA);
    expect(hit?.body).toContain("var(--hit-min)");
    expect(outsideMediaBlocks(css)).not.toContain(`[${HIT_ATTRIBUTE}`);
  });

  it("puts the expansion under the content so a nested control still gets the tap", () => {
    const hit = blockContaining(css, `[${HIT_ATTRIBUTE}]::after`)?.body ?? "";

    expect(hit).toMatch(new RegExp(`\\[${HIT_ATTRIBUTE}\\]\\s*\\{[^}]*isolation:\\s*isolate`));
    expect(hit).toMatch(new RegExp(`\\[${HIT_ATTRIBUTE}\\]::after\\s*\\{[^}]*z-index:\\s*-1`));
  });

  it("widens body line height on its own instead of sharing the hit block", () => {
    const density = blockContaining(css, ".markdown-body")?.body ?? "";

    expect(density).toMatch(/\.markdown-body\s*\{[^}]*line-height/);
    expect(density).not.toContain(`[${HIT_ATTRIBUTE}]`);
    expect(density).not.toMatch(/--(fs|control|space|radius)-/);
  });

  it("repeats the one layout criterion in every media block that decides narrow or wide", () => {
    const conditions = mediaBlocksIn(css)
      .map((block) => block.condition)
      .filter((condition) => /max-width:\s*76[78]px|min-width:\s*76[78]px/.test(condition));

    expect(conditions.length).toBeGreaterThan(0);
    for (const condition of conditions) {
      expect([NARROW_MEDIA, SHELL_DESKTOP_MEDIA]).toContain(condition);
    }
    expect(narrowBlocksIn(css).length).toBeGreaterThan(0);
  });

  it("names the drawer width once", () => {
    const widths = css.match(/min\(320px,\s*85vw\)/g) ?? [];

    expect(widths).toHaveLength(1);
  });
});
