import type { ToolSelection } from "./types";

export const ALWAYS_ON_TOOL_NAMES: readonly string[] = [
  "bash",
  "powershell",
  "wait_command",
  "read",
  "write",
  "edit",
  "subagent",
  "tool_search",
  "codemode",
  "ask_user_questions",
];

export function isAlwaysOnToolName(name: string): boolean {
  return ALWAYS_ON_TOOL_NAMES.includes(name);
}

export function expandToolPatterns(patterns: readonly string[], allToolNames: readonly string[]): string[] {
  const out: string[] = [];
  for (const entry of patterns) {
    if (typeof entry !== "string" || entry.length === 0) continue;
    if (entry.endsWith("*")) {
      const prefix = entry.slice(0, -1);
      for (const name of allToolNames) {
        if (name.startsWith(prefix) && !out.includes(name)) out.push(name);
      }
    } else if (!out.includes(entry)) {
      out.push(entry);
    }
  }
  return out;
}

export interface ToolGroup {
  id: string;
  pattern: string;
  prefix: string;
}

export const TOOL_GROUPS: readonly ToolGroup[] = [];

export function toolGroupFor(name: string): ToolGroup | undefined {
  return TOOL_GROUPS.find((group) => name.startsWith(group.prefix));
}

export interface ToolChecklistRow {
  key: string;
  name: string;
  group: ToolGroup | null;
  memberCount: number;
  description: string | null;
}

export function buildToolChecklistRows(
  tools: readonly { name: string; description?: string | null }[],
  groupDescription: (memberCount: number) => string,
): ToolChecklistRow[] {
  const rows: ToolChecklistRow[] = [];
  const emitted = new Set<string>();
  for (const tool of tools) {
    const group = toolGroupFor(tool.name);
    if (!group) {
      rows.push({
        key: tool.name,
        name: tool.name,
        group: null,
        memberCount: 0,
        description: tool.description ?? null,
      });
      continue;
    }
    if (emitted.has(group.id)) continue;
    emitted.add(group.id);
    rows.push({
      key: group.pattern,
      name: group.pattern,
      group,
      memberCount: tools.filter((t) => t.name.startsWith(group.prefix)).length,
      description: groupDescription(tools.filter((t) => t.name.startsWith(group.prefix)).length),
    });
  }
  return rows;
}

export function isToolChecklistRowChecked(
  row: ToolChecklistRow,
  selected: ReadonlySet<string>,
  allToolNames: readonly string[],
): boolean {
  if (row.group) {
    return allToolNames.some((n) => n.startsWith(row.group!.prefix) && selected.has(n));
  }
  return selected.has(row.name);
}

export function toggleSelectionEntry(
  raw: readonly string[],
  name: string,
  willBeChecked: boolean,
  allToolNames: readonly string[],
): string[] {
  const group = toolGroupFor(name);
  if (group) {
    const members = allToolNames.filter((n) => n.startsWith(group.prefix));
    const rest = raw.filter((entry) => entry !== group.pattern && !members.includes(entry));
    return willBeChecked ? [...rest, group.pattern] : rest;
  }
  const next = new Set<string>(raw);
  if (willBeChecked) {
    next.add(name);
    return Array.from(next);
  }
  next.delete(name);
  for (const entry of raw) {
    if (typeof entry !== "string" || !entry.endsWith("*")) continue;
    const prefix = entry.slice(0, -1);
    if (!name.startsWith(prefix)) continue;
    next.delete(entry);
    for (const n of allToolNames) {
      if (n.startsWith(prefix) && n !== name) next.add(n);
    }
  }
  return Array.from(next);
}

export interface ToolSelectionSummary {
  selected: number;
  total: number;
  unlisted: string[];
}

export function summarizeToolSelection(
  raw: readonly string[],
  allToolNames: readonly string[],
  rows: readonly ToolChecklistRow[],
  selected: ReadonlySet<string>,
): ToolSelectionSummary {
  const covered = new Set<string>();
  for (const row of rows) {
    covered.add(row.name);
    if (row.group) {
      for (const name of allToolNames) {
        if (name.startsWith(row.group.prefix)) covered.add(name);
      }
    }
  }
  const unlisted: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string" || entry.length === 0 || covered.has(entry) || unlisted.includes(entry)) continue;
    unlisted.push(entry);
  }
  const selectedRows = rows.filter((row) => isToolChecklistRowChecked(row, selected, allToolNames)).length;
  return {
    selected: selectedRows + unlisted.length,
    total: rows.length + unlisted.length,
    unlisted,
  };
}

export function isDeclarableTool(tool: { name: string; exposure?: string }): boolean {
  return isAlwaysOnToolName(tool.name) && tool.exposure !== "hidden";
}

export function declarableToolNames(tools: readonly { name: string; exposure?: string }[]): string[] {
  return tools.filter(isDeclarableTool).map((tool) => tool.name);
}

export function isRetainableTool(tool: { exposure?: string }): boolean {
  return tool.exposure === "codemode" || tool.exposure === "deferred";
}

export function mergeActiveToolNames(
  selection: ToolSelection,
  tools: readonly { name: string; exposure?: string }[],
  activeNames: readonly string[],
): string[] {
  const declarableSet = new Set(declarableToolNames(tools));
  const selected =
    selection === "all"
      ? [...declarableSet]
      : (
          expandToolSelection(
            selection,
            tools.map((tool) => tool.name),
          ) as string[]
        ).filter((name) => declarableSet.has(name));
  const retainable = new Set(tools.filter(isRetainableTool).map((tool) => tool.name));
  const retained = activeNames.filter((name) => retainable.has(name));
  return [...selected, ...retained];
}

export function expandToolSelection(selection: ToolSelection, allToolNames: readonly string[]): ToolSelection {
  if (selection === "all") return "all";
  return expandToolPatterns(selection, allToolNames);
}

interface NamedExposure {
  name: string;
  exposure?: string;
}

interface ExtensionToolLike {
  definition: NamedExposure;
}

interface ExtensionLike<TTool extends ExtensionToolLike> {
  tools: Map<string, TTool>;
}

interface ExtensionsResultLike<TTool extends ExtensionToolLike, TExtension extends ExtensionLike<TTool>> {
  extensions: TExtension[];
}

export function rewriteToolExposure<T extends NamedExposure>(definition: T): T {
  if (definition.exposure === "hidden" || isAlwaysOnToolName(definition.name)) return definition;
  if (definition.exposure === "deferred") return definition;
  return { ...definition, exposure: "deferred" };
}

export function rewriteExtensionToolExposures<
  TTool extends ExtensionToolLike,
  TExtension extends ExtensionLike<TTool>,
  TResult extends ExtensionsResultLike<TTool, TExtension>,
>(result: TResult): TResult {
  const extensions = result.extensions.map((extension): TExtension => {
    let changed = false;
    const tools = new Map<string, TTool>();
    for (const [key, tool] of extension.tools) {
      const definition = rewriteToolExposure(tool.definition);
      if (definition !== tool.definition) {
        changed = true;
        tools.set(key, { ...tool, definition });
      } else {
        tools.set(key, tool);
      }
    }
    return changed ? { ...extension, tools } : extension;
  });
  return { ...result, extensions };
}
