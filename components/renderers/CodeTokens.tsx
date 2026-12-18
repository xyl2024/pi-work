"use client";

import type { CSSProperties, ReactNode } from "react";
import { refractor } from "refractor";
import docker from "refractor/docker";
import graphql from "refractor/graphql";
import hcl from "refractor/hcl";
import jsx from "refractor/jsx";
import powershell from "refractor/powershell";
import protobuf from "refractor/protobuf";
import toml from "refractor/toml";
import tsx from "refractor/tsx";
import { codeTokenStyle } from "@/lib/client/code-theme";

for (const syntax of [tsx, jsx, toml, docker, graphql, hcl, powershell, protobuf]) {
  refractor.register(syntax);
}
refractor.alias("docker", "dockerfile");

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

function tokenInfoOf(node: HastNode): { token?: string; style?: CSSProperties } {
  const raw = node.properties?.className;
  if (!Array.isArray(raw)) return {};
  let token: string | undefined;
  let style: CSSProperties | undefined;
  for (const name of raw) {
    if (typeof name !== "string" || name === "token") continue;
    const tokenStyle = codeTokenStyle[name];
    if (tokenStyle) {
      token = name;
      style = { ...style, ...tokenStyle };
    }
  }
  return { token, style };
}

function mergeStyle(base: CSSProperties | undefined, next: CSSProperties | undefined): CSSProperties | undefined {
  if (!next) return base;
  return base ? { ...base, ...next } : next;
}

export function highlightLines(lines: string[], language: string | null): ReactNode[][] {
  const plain = lines.map((line) => (line ? [line] : []));
  if (!language || !refractor.registered(language)) return plain;

  let tree: HastNode;
  try {
    tree = refractor.highlight(lines.join("\n"), language) as unknown as HastNode;
  } catch {
    return plain;
  }

  const rows: ReactNode[][] = lines.map(() => []);
  let cursor = 0;
  let key = 0;

  const emitText = (value: string, style: CSSProperties | undefined, token: string | undefined) => {
    const parts = value.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) cursor += 1;
      const row = rows[cursor] ?? rows[rows.length - 1];
      if (!part || !row) return;
      if (!style) {
        row.push(part);
        return;
      }
      key += 1;
      row.push(
        <span key={key} style={style} data-token={token}>
          {part}
        </span>,
      );
    });
  };

  const walk = (node: HastNode, inheritedStyle: CSSProperties | undefined, inheritedToken: string | undefined) => {
    if (node.type === "text") {
      emitText(node.value ?? "", inheritedStyle, inheritedToken);
      return;
    }
    const info = node.type === "element" ? tokenInfoOf(node) : {};
    const style = mergeStyle(inheritedStyle, info.style);
    const token = info.token ?? inheritedToken;
    for (const child of node.children ?? []) walk(child, style, token);
  };

  walk(tree, undefined, undefined);
  return rows;
}

export type DiffSideKind = "add" | "del" | "context";

export function highlightDiffLines(texts: string[], kinds: DiffSideKind[], language: string | null): ReactNode[][] {
  if (!language || !refractor.registered(language)) {
    return texts.map((text) => (text ? [text] : []));
  }

  const rows: ReactNode[][] = texts.map(() => []);
  let start = 0;
  while (start < texts.length) {
    const kind = kinds[start];
    let end = start;
    while (end + 1 < texts.length && kinds[end + 1] === kind) end += 1;
    const group = highlightLines(texts.slice(start, end + 1), language);
    for (let i = 0; i <= end - start; i++) rows[start + i] = group[i];
    start = end + 1;
  }
  return rows;
}
