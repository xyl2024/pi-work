import { autoClose, parseExpression, split, tokenize, walkAST } from "@openuidev/lang-core";
import type { ASTNode } from "@openuidev/lang-core";
import { PI_WORK_UI_CATALOG_COMPONENTS, PI_WORK_UI_CATALOG_ROOT } from "./catalog.generated";

export const PI_WORK_UI_RENDER_MAX_BYTES = 16 * 1024;

export type PiWorkUiRenderErrorKind = "payload-too-large" | "syntax" | "unknown-component" | "missing-root";

export interface PiWorkUiRenderError {
  kind: PiWorkUiRenderErrorKind;
  message: string;
  component?: string;
  suggestions?: string[];
  line?: number;
}

export interface PiWorkUiRenderValidation {
  ok: boolean;
  bytes: number;
  errors: PiWorkUiRenderError[];
}

const COMPONENT_NAMES = new Set(PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name));

interface ParsedStatement {
  id: string;
  ast: ASTNode | null;
  start: number;
  end: number;
}

function collectComponentNames(node: ASTNode): string[] {
  const names: string[] = [];
  walkAST(node, (inner) => {
    if (inner.k === "Comp" && !names.includes(inner.name)) names.push(inner.name);
  });
  return names;
}

function lineAt(program: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < program.length; index += 1) {
    if (program[index] === "\n") line += 1;
  }
  return line;
}

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + cost);
      diagonal = above;
    }
  }
  return previous[b.length];
}

function similarity(left: string, right: string): number {
  const longest = Math.max(left.length, right.length);
  const spelling = longest === 0 ? 1 : 1 - editDistance(left.toLowerCase(), right.toLowerCase()) / longest;
  return Math.max(spelling, sharedWordScore(left, right));
}

function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");
}

function sharedWordScore(left: string, right: string): number {
  const leftWords = new Set(words(left));
  const rightWords = new Set(words(right));
  if (leftWords.size === 0 || rightWords.size === 0) return 0;
  const shared = [...leftWords].filter((word) => rightWords.has(word)).length;
  return shared / Math.max(leftWords.size, rightWords.size);
}

function similarComponentNames(name: string): string[] {
  return PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name)
    .map((candidate) => ({ candidate, score: similarity(name, candidate) }))
    .filter((entry) => entry.score >= 0.6)
    .sort((a, b) => b.score - a.score || a.candidate.localeCompare(b.candidate))
    .slice(0, 3)
    .map((entry) => entry.candidate);
}

function unknownComponentError(name: string): PiWorkUiRenderError {
  const suggestions = similarComponentNames(name);
  const advice =
    suggestions.length > 0
      ? `Use ${suggestions.join(" or ")} instead, or call get_schema on it before retrying.`
      : "Call search or list to find the right name, then retry.";
  return {
    kind: "unknown-component",
    component: name,
    suggestions,
    message: `Unknown component "${name}": it is not in the component library. ${advice}`,
  };
}

function parseStatements(program: string): ParsedStatement[] {
  return split(tokenize(program)).map((statement) => {
    let ast: ASTNode | null = null;
    try {
      ast = parseExpression(statement.tokens);
    } catch {
      ast = null;
    }
    return { id: statement.id, ast, start: statement.start ?? 0, end: statement.end ?? program.length };
  });
}

function unclosedSyntaxError(program: string, statements: ParsedStatement[]): PiWorkUiRenderError {
  const appended = autoClose(program).text.slice(program.length);
  const lastStart = statements.length > 0 ? statements[statements.length - 1].start : 0;
  const line = lineAt(program, lastStart);
  if (appended.includes('"') || appended.includes("'")) {
    return {
      kind: "syntax",
      line,
      message: `Line ${line}: a string literal is never closed, so it swallows the rest of the program. Close it with a quotation mark and retry.`,
    };
  }
  return {
    kind: "syntax",
    line,
    message: `Line ${line}: unbalanced brackets — the program ends with \`${appended}\` still open, or with a bracket closed in the wrong order. Match every "(" with ")" and every "[" with "]", then retry.`,
  };
}

function strayLineErrors(program: string, statements: ParsedStatement[]): PiWorkUiRenderError[] {
  const errors: PiWorkUiRenderError[] = [];
  let offset = 0;
  for (const line of program.split("\n")) {
    const trimmed = line.trim();
    const start = offset + (line.length - line.trimStart().length);
    const inside = statements.some((statement) => start >= statement.start && start <= statement.end);
    if (trimmed !== "" && !inside) {
      const lineNumber = lineAt(program, start);
      errors.push({
        kind: "syntax",
        line: lineNumber,
        message: `Line ${lineNumber}: \`${trimmed}\` is not a statement. Every line must look like \`name = Component(...)\`, continue an expression, or be blank.`,
      });
    }
    offset += line.length + 1;
  }
  return errors;
}

function malformedStatementErrors(statements: ParsedStatement[], program: string): PiWorkUiRenderError[] {
  return statements
    .filter((statement) => statement.ast === null || statement.ast.k === "Null")
    .map((statement) => {
      const line = lineAt(program, statement.start);
      return {
        kind: "syntax" as const,
        line,
        message: `Line ${line}: statement \`${statement.id}\` does not evaluate to anything. Check for a stray \`=\` or an argument that is not a value.`,
      };
    });
}

function syntaxErrors(program: string, statements: ParsedStatement[]): PiWorkUiRenderError[] {
  if (autoClose(program).wasIncomplete) return [unclosedSyntaxError(program, statements)];

  const errors = [...strayLineErrors(program, statements), ...malformedStatementErrors(statements, program)];
  return errors.slice(0, 3);
}

export function formatPiWorkUiRenderErrors(errors: readonly PiWorkUiRenderError[]): string {
  return errors.map((error) => error.message).join("\n");
}

export function validatePiWorkUiProgram(program: string): PiWorkUiRenderValidation {
  const bytes = new TextEncoder().encode(program).length;
  if (bytes > PI_WORK_UI_RENDER_MAX_BYTES) {
    return {
      ok: false,
      bytes,
      errors: [
        {
          kind: "payload-too-large",
          message: `Program is ${bytes} bytes and the limit is ${PI_WORK_UI_RENDER_MAX_BYTES} bytes (16 KiB). Split it into several smaller cards or move long text into fewer components.`,
        },
      ],
    };
  }

  const statements = parseStatements(program);
  const syntax = syntaxErrors(program, statements);
  if (syntax.length > 0) return { ok: false, bytes, errors: syntax };

  const errors: PiWorkUiRenderError[] = [];
  const reported = new Set<string>();
  for (const statement of statements) {
    if (statement.ast === null) continue;
    for (const name of collectComponentNames(statement.ast)) {
      if (COMPONENT_NAMES.has(name) || reported.has(name)) continue;
      reported.add(name);
      errors.push(unknownComponentError(name));
    }
  }

  const rootStatement = statements.find((statement) => statement.id === "root");
  if (!rootStatement) {
    errors.push({
      kind: "missing-root",
      message: `No root statement: nothing would render. Add \`root = ${PI_WORK_UI_CATALOG_ROOT}([...])\` and put the components to show inside it.`,
    });
  } else if (rootStatement.ast === null || collectComponentNames(rootStatement.ast).length === 0) {
    errors.push({
      kind: "missing-root",
      message: `root does not evaluate to a component call. Assign a component tree to it, for example \`root = ${PI_WORK_UI_CATALOG_ROOT}([...])\`.`,
    });
  }

  return { ok: errors.length === 0, bytes, errors };
}
