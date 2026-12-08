import { filterMainViewRows } from "./main-view-filter";
import {
  parseMemorySource,
  type MemoryNote,
  type MemoryNoteDraft,
  type MemoryNoteState,
} from "./memory-note";

export { isCwdMemoryScope, memoryScopeCwd, parseMemoryNoteDraft, parseMemorySource } from "./memory-note";

export const MEMORY_FILTER_ALL = "all";

export interface MemoryNoteRow {
  file: string;
  title: string;
  summary: string;
  scope: string;
  state: MemoryNoteState;
  checked: string | null;
  pinned: boolean;
  archived: boolean;
}

export interface MemoryDigestBody {
  lines: string[];
  omitted: number;
}

export interface MemoryNoteSourceRef {
  raw: string;
  sessionId: string;
  entryId: string;
  resolvable: boolean;
}

export interface MemoryNotesResponse {
  notes: MemoryNoteRow[];
  archived: MemoryNoteRow[];
  digest: MemoryDigestBody;
  diagnostics: string[];
}

export interface MemoryNoteDetailResponse {
  note: MemoryNoteRow;
  draft: MemoryNoteDraft;
  sources: MemoryNoteSourceRef[];
  mtime: string;
}

export interface MemoryNoteFilter {
  scope: string;
  state: string;
  archived: boolean;
  query: string;
}

const SOURCE_LIST_SEPARATOR = ",";

export function memoryNoteRowFrom(note: MemoryNote, archived: boolean): MemoryNoteRow {
  return {
    file: note.file,
    title: note.title,
    summary: note.summary,
    scope: note.scope,
    state: note.state,
    checked: note.checked,
    pinned: note.pinned,
    archived,
  };
}

export function memoryNoteDraftOf(note: MemoryNote): MemoryNoteDraft {
  return {
    title: note.title,
    summary: note.summary,
    scope: note.scope,
    state: note.state,
    checked: note.checked,
    sources: [...note.sources],
    pinned: note.pinned,
    body: note.body,
  };
}

export function sameMemoryDraft(left: MemoryNoteDraft, right: MemoryNoteDraft): boolean {
  return (
    left.title === right.title &&
    left.summary === right.summary &&
    left.scope === right.scope &&
    left.state === right.state &&
    left.checked === right.checked &&
    left.pinned === right.pinned &&
    left.sources.join("\n") === right.sources.join("\n") &&
    left.body === right.body
  );
}

export function filterMemoryNotes(
  notes: readonly MemoryNoteRow[],
  filter: MemoryNoteFilter,
): MemoryNoteRow[] {
  const scope = filter.scope === MEMORY_FILTER_ALL ? null : filter.scope;
  const state = filter.state === MEMORY_FILTER_ALL ? null : filter.state;
  return filterMainViewRows(
    notes.filter(
      (note) =>
        note.archived === filter.archived &&
        (scope === null || note.scope === scope) &&
        (state === null || note.state === state),
    ),
    filter.query,
    (note) => [note.title, note.summary, note.file],
  );
}

const SCOPE_ORDER: Record<string, number> = { user: 0, machine: 1 };

export function memoryScopeChoices(notes: readonly MemoryNoteRow[]): string[] {
  const scopes = new Set(notes.map((note) => note.scope));
  return [...scopes].sort((left, right) => {
    const leftRank = SCOPE_ORDER[left] ?? 2;
    const rightRank = SCOPE_ORDER[right] ?? 2;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return left.localeCompare(right);
  });
}

export const EMPTY_MEMORY_DIGEST: MemoryDigestBody = { lines: [], omitted: 0 };

export function memorySourceRefs(
  sources: readonly string[],
  isKnownSession: (sessionId: string) => boolean,
): MemoryNoteSourceRef[] {
  const refs: MemoryNoteSourceRef[] = [];
  for (const raw of sources) {
    const parsed = parseMemorySource(raw);
    if (parsed === null) continue;
    refs.push({ raw, ...parsed, resolvable: isKnownSession(parsed.sessionId) });
  }
  return refs;
}
