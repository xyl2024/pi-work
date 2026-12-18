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

export interface PromptInjectionRegistration {
  id: string;
  text: string;
  scope: PromptInjectionScope;
  source: string;
}

export interface PromptInjectionDisplay {
  id: string;
  text: string;
  label?: string;
}

export type PromptInjectionLogEntryData =
  { version: 1; action: "set"; entry: PromptInjectionEntry } | { version: 1; action: "remove"; id: string };

export type PromptInjectionRegistrationValidation =
  { ok: true; registration: PromptInjectionRegistration } | { ok: false; message: string };

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isPromptInjectionScope(value: unknown): value is PromptInjectionScope {
  return typeof value === "string" && (PROMPT_INJECTION_SCOPES as readonly string[]).includes(value);
}

export function validatePromptInjectionRegistration(value: unknown): PromptInjectionRegistrationValidation {
  if (typeof value !== "object" || value === null) {
    return { ok: false, message: "Prompt injection registration must be an object" };
  }
  const record = value as Record<string, unknown>;
  if (!nonEmptyString(record.id)) {
    return { ok: false, message: "Prompt injection requires a non-empty id" };
  }
  if (!nonEmptyString(record.text)) {
    return { ok: false, message: "Prompt injection requires non-empty text" };
  }
  if (!nonEmptyString(record.source)) {
    return { ok: false, message: "Prompt injection requires a non-empty source" };
  }
  if (!isPromptInjectionScope(record.scope)) {
    return { ok: false, message: `Unknown prompt injection scope: ${String(record.scope)}` };
  }
  return {
    ok: true,
    registration: {
      id: record.id,
      text: record.text,
      scope: record.scope,
      source: record.source,
    },
  };
}

export function isPromptInjectionEntry(value: unknown): value is PromptInjectionEntry {
  if (typeof value !== "object" || value === null) return false;
  if (!validatePromptInjectionRegistration(value).ok) return false;
  const createdAt = (value as Record<string, unknown>).createdAt;
  return typeof createdAt === "number" && Number.isFinite(createdAt);
}

export function isPromptInjectionLogEntryData(value: unknown): value is PromptInjectionLogEntryData {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return false;
  if (record.action === "set") return isPromptInjectionEntry(record.entry);
  if (record.action === "remove") return typeof record.id === "string" && record.id.trim().length > 0;
  return false;
}

export function promptInjectionLabel(entry: Pick<PromptInjectionEntry, "id" | "source">): string {
  return `${entry.source}:${entry.id}`;
}

export function promptInjectionSectionName(id: string): string {
  return `injected_${id.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;
}
