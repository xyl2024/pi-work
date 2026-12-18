export const SYSTEM_PROMPT_INJECTION_ENTRY_TYPE = "system_prompt_injection";

export const PROMPT_INJECTION_SCOPES = ["request", "run", "session", "persistent"] as const;

export type PromptInjectionScope = (typeof PROMPT_INJECTION_SCOPES)[number];

export interface PromptInjectionEntry {
  id: string;
  text: string;
  scope: PromptInjectionScope;
  source: string;
  createdAt: number;
}

export type PromptInjectionLogEntryData =
  { version: 1; action: "set"; entry: PromptInjectionEntry } | { version: 1; action: "remove"; id: string };

export function isPromptInjectionScope(value: unknown): value is PromptInjectionScope {
  return typeof value === "string" && (PROMPT_INJECTION_SCOPES as readonly string[]).includes(value);
}

export function isPromptInjectionEntry(value: unknown): value is PromptInjectionEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    entry.id.trim().length > 0 &&
    typeof entry.text === "string" &&
    entry.text.trim().length > 0 &&
    typeof entry.source === "string" &&
    entry.source.trim().length > 0 &&
    typeof entry.createdAt === "number" &&
    Number.isFinite(entry.createdAt) &&
    isPromptInjectionScope(entry.scope)
  );
}

export function isPromptInjectionLogEntryData(value: unknown): value is PromptInjectionLogEntryData {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return false;
  if (record.action === "set") return isPromptInjectionEntry(record.entry);
  if (record.action === "remove") return typeof record.id === "string" && record.id.trim().length > 0;
  return false;
}

export function promptInjectionLabelKey(entry: Pick<PromptInjectionEntry, "id" | "source">): string {
  return `${entry.source}:${entry.id}`;
}

export function promptInjectionSectionName(id: string): string {
  return `injected_${id.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;
}
