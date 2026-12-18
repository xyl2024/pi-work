import {
  isPromptInjectionLogEntryData,
  promptInjectionLabel,
  SYSTEM_PROMPT_INJECTION_ENTRY_TYPE,
  validatePromptInjectionRegistration,
  type PromptInjectionDisplay,
  type PromptInjectionEntry,
  type PromptInjectionLogEntryData,
  type PromptInjectionRegistration,
  type PromptInjectionScope,
} from "../../shared/system-prompt-injections";

export type { PromptInjectionRegistration };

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

export type PromptInjectionActionTarget = Pick<PromptInjectionState, "register" | "revoke" | "clear" | "list">;

export interface PromptInjectionStateOptions {
  now?: () => number;
  persist?: (entry: PromptInjectionLogEntryData) => void;
}

function validatedRegistration(input: PromptInjectionRegistration): PromptInjectionRegistration {
  const result = validatePromptInjectionRegistration(input);
  if (!result.ok) throw new Error(result.message);
  return result.registration;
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
      const valid = validatedRegistration(input);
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

export function promptInjectionsToRender(entries: readonly PromptInjectionEntry[]): PromptInjectionDisplay[] {
  return entries.map((entry) => ({
    id: entry.id,
    text: entry.text,
    label: promptInjectionLabel(entry),
  }));
}
