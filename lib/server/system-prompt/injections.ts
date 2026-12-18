import {
  isPromptInjectionLogEntryData,
  isPromptInjectionScope,
  promptInjectionLabelKey,
  SYSTEM_PROMPT_INJECTION_ENTRY_TYPE,
  type PromptInjectionEntry,
  type PromptInjectionLogEntryData,
  type PromptInjectionScope,
} from "../../shared/system-prompt-injections";
import type { SystemPromptInjection } from "./renderer";

export interface PromptInjectionRegistration {
  id: string;
  text: string;
  scope: PromptInjectionScope;
  source: string;
}

export interface PromptInjectionClearFilter {
  source?: string;
  scope?: PromptInjectionScope;
}

export interface PromptInjectionState {
  register(input: PromptInjectionRegistration): PromptInjectionEntry;
  revoke(id: string): PromptInjectionEntry | null;
  clear(filter?: PromptInjectionClearFilter): PromptInjectionEntry[];
  endRequest(): PromptInjectionEntry[];
  endRun(): PromptInjectionEntry[];
  list(): PromptInjectionEntry[];
  restorePersistent(entries: readonly PromptInjectionEntry[]): void;
}

export interface PromptInjectionStateOptions {
  now?: () => number;
  persist?: (entry: PromptInjectionLogEntryData) => void;
}

function validateRegistration(input: PromptInjectionRegistration): PromptInjectionRegistration {
  if (typeof input.id !== "string" || input.id.trim().length === 0) {
    throw new Error("Prompt injection requires a non-empty id");
  }
  if (typeof input.text !== "string" || input.text.trim().length === 0) {
    throw new Error("Prompt injection requires non-empty text");
  }
  if (typeof input.source !== "string" || input.source.trim().length === 0) {
    throw new Error("Prompt injection requires a non-empty source");
  }
  if (!isPromptInjectionScope(input.scope)) {
    throw new Error(`Unknown prompt injection scope: ${String(input.scope)}`);
  }
  return input;
}

function matchesFilter(entry: PromptInjectionEntry, filter: PromptInjectionClearFilter): boolean {
  if (filter.source !== undefined && entry.source !== filter.source) return false;
  if (filter.scope !== undefined && entry.scope !== filter.scope) return false;
  return true;
}

export function createPromptInjectionState(options: PromptInjectionStateOptions = {}): PromptInjectionState {
  const now = options.now ?? (() => Date.now());
  const persist = options.persist ?? (() => {});
  const entries = new Map<string, PromptInjectionEntry>();

  const remove = (ids: readonly string[]): PromptInjectionEntry[] => {
    const removed: PromptInjectionEntry[] = [];
    for (const id of ids) {
      const entry = entries.get(id);
      if (!entry) continue;
      entries.delete(id);
      removed.push(entry);
      if (entry.scope === "persistent") persist({ version: 1, action: "remove", id });
    }
    return removed;
  };

  const removeWhere = (predicate: (entry: PromptInjectionEntry) => boolean): PromptInjectionEntry[] => {
    return remove([...entries.values()].filter(predicate).map((entry) => entry.id));
  };

  return {
    register(input) {
      const valid = validateRegistration(input);
      const existing = entries.get(valid.id);
      const entry: PromptInjectionEntry = {
        id: valid.id,
        text: valid.text,
        scope: valid.scope,
        source: valid.source,
        createdAt: now(),
      };
      entries.set(entry.id, entry);
      if (entry.scope === "persistent") {
        persist({ version: 1, action: "set", entry });
      } else if (existing?.scope === "persistent") {
        persist({ version: 1, action: "remove", id: entry.id });
      }
      return entry;
    },

    revoke(id) {
      const existing = entries.get(id);
      if (!existing) return null;
      remove([id]);
      return existing;
    },

    clear(filter = {}) {
      return removeWhere((entry) => matchesFilter(entry, filter));
    },

    endRequest() {
      return removeWhere((entry) => entry.scope === "request");
    },

    endRun() {
      return removeWhere((entry) => entry.scope === "run");
    },

    list() {
      return [...entries.values()].map((entry) => ({ ...entry }));
    },

    restorePersistent(restored) {
      const active = new Map<string, PromptInjectionEntry>();
      for (const entry of restored) {
        if (entry.scope !== "persistent") continue;
        active.set(entry.id, { ...entry });
      }
      for (const [id, entry] of active) {
        if (entries.has(id)) continue;
        entries.set(id, entry);
      }
    },
  };
}

export function persistentPromptInjectionsFromBranch(branch: readonly unknown[]): PromptInjectionEntry[] {
  const active = new Map<string, PromptInjectionEntry>();
  for (const raw of branch) {
    const record = raw as { type?: string; customType?: string; data?: unknown };
    if (record.type !== "custom" || record.customType !== SYSTEM_PROMPT_INJECTION_ENTRY_TYPE) continue;
    if (!isPromptInjectionLogEntryData(record.data)) continue;
    if (record.data.action === "set") {
      if (record.data.entry.scope !== "persistent") continue;
      active.set(record.data.entry.id, { ...record.data.entry });
    } else {
      active.delete(record.data.id);
    }
  }
  return [...active.values()];
}

export function promptInjectionsToRender(entries: readonly PromptInjectionEntry[]): SystemPromptInjection[] {
  return entries.map((entry) => ({
    id: entry.id,
    text: entry.text,
    labelKey: promptInjectionLabelKey(entry),
  }));
}
