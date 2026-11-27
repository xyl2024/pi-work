import type { CSSProperties } from "react";

export const codeTokenStyle: Record<string, CSSProperties> = {
  keyword: { color: "var(--code-keyword)" },
  boolean: { color: "var(--code-keyword)" },
  constant: { color: "var(--code-keyword)" },
  important: { color: "var(--code-keyword)" },
  atrule: { color: "var(--code-keyword)" },
  rule: { color: "var(--code-keyword)" },
  deleted: { color: "var(--code-keyword)" },

  string: { color: "var(--code-string)" },
  char: { color: "var(--code-string)" },
  "attr-value": { color: "var(--code-string)" },
  regex: { color: "var(--code-string)" },
  url: { color: "var(--code-string)" },

  number: { color: "var(--code-number)" },
  symbol: { color: "var(--code-number)" },
  property: { color: "var(--code-number)" },
  "attr-name": { color: "var(--code-number)" },
  variable: { color: "var(--code-number)" },
  operator: { color: "var(--code-number)" },

  function: { color: "var(--code-function)" },
  "function-variable": { color: "var(--code-function)" },
  "class-name": { color: "var(--code-function)" },
  "maybe-class-name": { color: "var(--code-function)" },

  comment: { color: "var(--code-comment)" },
  prolog: { color: "var(--code-comment)" },
  doctype: { color: "var(--code-comment)" },
  cdata: { color: "var(--code-comment)" },

  tag: { color: "var(--code-tag)" },
  selector: { color: "var(--code-tag)" },
  inserted: { color: "var(--code-tag)" },

  builtin: { color: "var(--code-constant)" },
  meta: { color: "var(--code-constant)" },
  entity: { color: "var(--code-constant)" },

  bold: { fontWeight: 600 },
  italic: { fontStyle: "italic" },
  namespace: { opacity: 0.7 },
};

export const codeTheme: Record<string, CSSProperties> = {
  'code[class*="language-"]': { color: "var(--text)" },
  'pre[class*="language-"]': { color: "var(--text)" },
  ...codeTokenStyle,
};
