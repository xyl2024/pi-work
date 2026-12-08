export const MEMORY_DIR_NAME = "memory";
export const MEMORY_NOTES_DIR_NAME = "notes";
export const MEMORY_ARCHIVE_DIR_NAME = "_archive";
export const MEMORY_ARCHIVE_SUFFIX = ".bak";
export const MEMORY_LEGACY_ENTRY_SEPARATOR = "\n§\n";

export const MEMORY_SUMMARY_MAX = 120;
export const MEMORY_BODY_MAX = 2000;
export const MEMORY_DIGEST_BUDGET = 4000;

export const MEMORY_DIGEST_HEADING = "Current memory digest:";

const FRONTMATTER_DELIMITER = "---";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const MEMORY_NOTE_STATES = ["verified", "unverified", "refuted"] as const;

export type MemoryNoteState = (typeof MEMORY_NOTE_STATES)[number];

export interface MemoryNoteStateText {
  promptLabel: string;
  labelKey: string;
}

export const MEMORY_NOTE_STATE_TEXT: Record<MemoryNoteState, MemoryNoteStateText> = {
  verified: { promptLabel: "verified", labelKey: "Verified" },
  unverified: { promptLabel: "unchecked", labelKey: "Unverified" },
  refuted: { promptLabel: "refuted", labelKey: "Refuted" },
};

export function isMemoryNoteState(value: unknown): value is MemoryNoteState {
  return typeof value === "string" && (MEMORY_NOTE_STATES as readonly string[]).includes(value);
}

export const MEMORY_SOURCE_PATTERN = /^[^:\s]+:[^:\s]+$/;

export function isMemorySource(value: string): boolean {
  return MEMORY_SOURCE_PATTERN.test(value);
}

export function parseMemorySource(raw: string): { sessionId: string; entryId: string } | null {
  const match = /^([^:\s]+):([^:\s]+)$/.exec(raw);
  if (!match) return null;
  return { sessionId: match[1], entryId: match[2] };
}

export function isMemorySourceList(value: string): boolean {
  const parts = value.split(",").map((part) => part.trim());
  return parts.length > 0 && parts.every(isMemorySource);
}

export const MEMORY_SCOPE_CWD_PREFIX = "cwd:";

export function isCwdMemoryScope(scope: string): boolean {
  return scope.startsWith(MEMORY_SCOPE_CWD_PREFIX);
}

export function memoryScopeCwd(scope: string): string {
  return isCwdMemoryScope(scope) ? scope.slice(MEMORY_SCOPE_CWD_PREFIX.length) : "";
}

export interface MemoryNote {
  file: string;
  title: string;
  summary: string;
  scope: string;
  state: MemoryNoteState;
  checked: string | null;
  sources: string[];
  pinned: boolean;
  body: string;
}

export type MemoryNoteDraft = Omit<MemoryNote, "file">;

export type MemoryNoteDraftProblem = "title" | "summary" | "scope" | "state" | "checked";

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMemoryNoteDraft(value: unknown): MemoryNoteDraft | null {
  if (!isRecordValue(value)) return null;
  const { title, summary, scope, state, checked, sources, pinned, body } = value;
  if (typeof title !== "string" || typeof summary !== "string" || typeof scope !== "string") return null;
  if (!isMemoryNoteState(state) || typeof pinned !== "boolean" || typeof body !== "string") return null;
  if (checked !== null && checked !== undefined && typeof checked !== "string") return null;
  if (!Array.isArray(sources)) return null;
  const parsedSources: string[] = [];
  for (const source of sources) {
    if (typeof source !== "string") return null;
    parsedSources.push(source);
  }
  return {
    title,
    summary,
    scope,
    state,
    checked: checked ?? null,
    sources: parsedSources,
    pinned,
    body,
  };
}

export interface MemoryNoteParseResult {
  note: MemoryNote | null;
  diagnostics: string[];
}

function truncate(text: string, limit: number): string {
  const characters = Array.from(text);
  if (characters.length <= limit) return text;
  return `${characters.slice(0, Math.max(0, limit - 1)).join("")}…`;
}

export function clampMemorySummary(text: string): string {
  return truncate(text.replace(/\s+/g, " ").trim(), MEMORY_SUMMARY_MAX);
}

export function clampMemoryBody(text: string): string {
  return truncate(text.trim(), MEMORY_BODY_MAX);
}

function normalizeOneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) return trimmed;
  return trimmed
    .slice(1, -1)
    .replace(/\\"/g, '"')
    .replace(/\\n/g, "\n");
}

function quote(value: string): string {
  const oneLine = normalizeOneLine(value);
  if (!/[:#"\\]/.test(oneLine)) return oneLine;
  return `"${oneLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

interface FrontmatterFields {
  scalars: Map<string, string>;
  lists: Map<string, string[]>;
}

function parseFrontmatterFields(lines: readonly string[]): FrontmatterFields {
  const scalars = new Map<string, string>();
  const lists = new Map<string, string[]>();
  let currentListKey: string | null = null;
  for (const line of lines) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && currentListKey !== null) {
      lists.get(currentListKey)?.push(unquote(item[1]));
      continue;
    }
    const entry = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!entry) {
      currentListKey = null;
      continue;
    }
    const [, key, rawValue] = entry;
    const value = unquote(rawValue);
    if (value === "") {
      currentListKey = key;
      lists.set(key, []);
      continue;
    }
    currentListKey = null;
    scalars.set(key, value);
  }
  return { scalars, lists };
}

function splitFrontmatter(raw: string): { frontmatter: string[]; body: string } | null {
  const lines = raw.split(/\r?\n/);
  if (lines[0]?.trim() !== FRONTMATTER_DELIMITER) return null;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === FRONTMATTER_DELIMITER);
  if (end < 0) return null;
  return { frontmatter: lines.slice(1, end), body: lines.slice(end + 1).join("\n") };
}

function parseState(value: string | undefined): MemoryNoteState | "invalid" {
  if (value === undefined) return "unverified";
  return isMemoryNoteState(value) ? value : "invalid";
}

function parseScope(value: string | undefined): string | null {
  if (value === undefined) return "machine";
  if (value === "user" || value === "machine") return value;
  if (isCwdMemoryScope(value) && memoryScopeCwd(value).startsWith("/")) return value;
  return null;
}

export function isMemoryNoteVisibleInScope(scope: string, cwd: string): boolean {
  if (scope === "user" || scope === "machine") return true;
  return scope === `${MEMORY_SCOPE_CWD_PREFIX}${cwd}`;
}

export function isAllowedMemoryScope(scope: string): boolean {
  return parseScope(scope) !== null;
}

export function memoryNoteDraftProblems(draft: MemoryNoteDraft): MemoryNoteDraftProblem[] {
  const problems: MemoryNoteDraftProblem[] = [];
  if (normalizeOneLine(draft.title) === "") problems.push("title");
  if (normalizeOneLine(draft.summary) === "") problems.push("summary");
  if (!isAllowedMemoryScope(draft.scope)) problems.push("scope");
  if (!isMemoryNoteState(draft.state)) problems.push("state");
  if (draft.checked !== null && !DATE_PATTERN.test(draft.checked)) problems.push("checked");
  return problems;
}

export function isArchivedMemoryFile(file: string): boolean {
  return file.split("/").includes(MEMORY_ARCHIVE_DIR_NAME);
}

export function isAllowedMemoryNoteFileName(name: string): boolean {
  if (name !== name.trim()) return false;
  if (name.includes("/") || name.includes("\\")) return false;
  if (name.startsWith(".")) return false;
  if (!name.endsWith(".md")) return false;
  return name.length > ".md".length;
}

export function memoryNoteFileName(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const named = trimmed.endsWith(".md") ? trimmed : `${trimmed}.md`;
  return isAllowedMemoryNoteFileName(named) ? named : null;
}

export function parseMemoryNote(file: string, raw: string): MemoryNoteParseResult {
  const split = splitFrontmatter(raw);
  if (split === null) {
    return { note: null, diagnostics: [`${file}: frontmatter missing or unterminated`] };
  }
  const { scalars, lists } = parseFrontmatterFields(split.frontmatter);
  const diagnostics: string[] = [];

  const title = normalizeOneLine(scalars.get("title") ?? "");
  if (title === "") return { note: null, diagnostics: [`${file}: title missing`] };
  const rawSummary = normalizeOneLine(scalars.get("summary") ?? "");
  if (rawSummary === "") return { note: null, diagnostics: [`${file}: summary missing`] };
  const summary = clampMemorySummary(rawSummary);
  if (summary !== rawSummary) diagnostics.push(`${file}: summary truncated to ${MEMORY_SUMMARY_MAX} characters`);

  const scope = parseScope(scalars.get("scope"));
  if (scope === null) {
    return { note: null, diagnostics: [`${file}: scope invalid`] };
  }

  const state = parseState(scalars.get("state"));
  if (state === "invalid") {
    return { note: null, diagnostics: [`${file}: state invalid`] };
  }

  const rawChecked = scalars.get("checked");
  let checked: string | null = null;
  if (rawChecked !== undefined) {
    if (DATE_PATTERN.test(rawChecked)) checked = rawChecked;
    else diagnostics.push(`${file}: checked is not a date`);
  }

  const sources = (lists.get("sources") ?? []).filter((source) => {
    if (!isMemorySource(source)) {
      diagnostics.push(`${file}: source "${source}" is not <sessionId>:<entryId>`);
      return false;
    }
    return true;
  });

  const pinned = scalars.get("pinned") === "true";
  const rawBody = split.body.trim();
  const body = clampMemoryBody(rawBody);
  if (body !== rawBody) diagnostics.push(`${file}: body truncated to ${MEMORY_BODY_MAX} characters`);

  return {
    note: {
      file,
      title,
      summary,
      scope,
      state: sources.length === 0 ? "unverified" : state,
      checked,
      sources,
      pinned,
      body,
    },
    diagnostics,
  };
}

export function serializeMemoryNote(note: MemoryNoteDraft): string {
  const lines = [
    FRONTMATTER_DELIMITER,
    `title: ${quote(note.title)}`,
    `summary: ${quote(clampMemorySummary(note.summary))}`,
    `scope: ${quote(note.scope)}`,
    `state: ${note.sources.length === 0 ? "unverified" : note.state}`,
  ];
  if (note.checked !== null && DATE_PATTERN.test(note.checked)) lines.push(`checked: ${note.checked}`);
  if (note.sources.length > 0) {
    lines.push("sources:");
    for (const source of note.sources) lines.push(`  - ${source}`);
  }
  if (note.pinned) lines.push("pinned: true");
  lines.push(FRONTMATTER_DELIMITER, "", clampMemoryBody(note.body));
  return `${lines.join("\n")}\n`;
}

function checkedSortValue(note: MemoryNote): string {
  return note.checked ?? "";
}

export function orderMemoryNotesForDigest(notes: readonly MemoryNote[]): MemoryNote[] {
  return [...notes].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    const leftChecked = checkedSortValue(left);
    const rightChecked = checkedSortValue(right);
    if (leftChecked !== rightChecked) return rightChecked.localeCompare(leftChecked);
    return left.file.localeCompare(right.file);
  });
}

export function memoryNoteCheckedLabel(note: MemoryNote): string {
  if (note.state === "verified" && note.checked !== null) return note.checked;
  return MEMORY_NOTE_STATE_TEXT[note.state].promptLabel;
}

export function renderMemoryDigestLine(note: MemoryNote): string {
  return `- ${note.title} — ${note.summary} (${note.scope}, ${memoryNoteCheckedLabel(note)})`;
}

export interface MemoryDigest {
  text: string;
  lines: string[];
  omitted: number;
}

function renderOmittedNotice(omitted: number): string {
  return `Notes not listed: ${omitted}`;
}

function composeDigest(kept: readonly string[], omitted: number): string {
  const parts = [...kept];
  if (omitted > 0) parts.push(renderOmittedNotice(omitted));
  return parts.join("\n");
}

export interface MemoryDigestInput {
  notes: readonly MemoryNote[];
  cwd: string;
  budget?: number;
}

export function renderMemoryDigest(input: MemoryDigestInput): MemoryDigest {
  const budget = input.budget ?? MEMORY_DIGEST_BUDGET;
  const lines = orderMemoryNotesForDigest(
    input.notes.filter(
      (note) => !isArchivedMemoryFile(note.file) && isMemoryNoteVisibleInScope(note.scope, input.cwd),
    ),
  ).map(renderMemoryDigestLine);

  const kept: string[] = [];
  for (const line of lines) {
    const candidate = [...kept, line];
    if (composeDigest(candidate, lines.length - candidate.length).length > budget) break;
    kept.push(line);
  }
  const omitted = lines.length - kept.length;
  return { text: composeDigest(kept, omitted), lines: kept, omitted };
}

export function renderMemoryNoteGuidance(memoryDir: string): string {
  return [
    "Memory guidelines:",
    `- Memory notes are the only memory content: one Markdown file per note in ${memoryDir}, read and written with read / write / edit / bash.`,
    `- Note format: frontmatter with title, summary (one line, at most ${MEMORY_SUMMARY_MAX} characters, what this note predicts), scope (user, machine or cwd:<absolute path>), state (verified or unverified), checked (YYYY-MM-DD) and sources (<sessionId>:<entryId>), plus an optional pinned flag; the body is plain Markdown, at most ${MEMORY_BODY_MAX} characters, never injected. A note without sources stays unverified.`,
    "- Record only what exists by being derived and disappears unless you look at it: rules, strategies, preferences, methods that worked, traps. Never record state you can read again at any time.",
    "- In a session write only what this session or the next turn needs right now; cross-session upkeep belongs to dreaming.",
  ].join("\n");
}

export function renderMemoryEmptyState(): string {
  return "No memory notes yet. Create one only when a fact is learned; never pre-create files and never write placeholder content.";
}

export function renderMemoryInjectionBlock(digest: MemoryDigest, memoryDir: string): string {
  const guidance = renderMemoryNoteGuidance(memoryDir);
  const digestText = digest.text.trim();
  const body =
    digestText.length === 0
      ? `${guidance}\n\n${renderMemoryEmptyState()}`
      : `${guidance}\n\n${MEMORY_DIGEST_HEADING}\n${digestText}`;
  return `<memory>\n${body}\n</memory>`;
}

export interface MemoryNotesMigrationInput {
  indexRaw: string | null;
  memoryRaw: string | null;
  userRaw: string | null;
  detailFiles: Readonly<Record<string, string>>;
  existingNotes: readonly string[];
}

export interface MemoryNotesMigrationWrite {
  file: string;
  content: string;
}

export interface MemoryNotesMigrationArchive {
  from: string;
  to: string;
}

export interface MemoryNotesMigrationPlan {
  writes: readonly MemoryNotesMigrationWrite[];
  archives: readonly MemoryNotesMigrationArchive[];
}

const LEGACY_SOURCES = ["MEMORY.md", "USER.md"] as const;

function parseIndexLines(indexRaw: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of indexRaw.split("\n")) {
    const match = /^-\s+(.+?)\s+—\s+(.*)$/.exec(line.trim());
    if (!match) continue;
    const file = match[1].trim().split(/[/\\]/).pop() ?? "";
    if (!isAllowedMemoryNoteFileName(file)) continue;
    entries.set(file, match[2].trim());
  }
  return entries;
}

function noteTitleFromFile(file: string): string {
  const stem = file.slice(0, -".md".length).replace(/[-_]+/g, " ").trim();
  return stem === "" ? file : stem;
}

function splitLegacyEntries(raw: string): string[] {
  if (raw.trim().length === 0) return [];
  return raw
    .split(MEMORY_LEGACY_ENTRY_SEPARATOR)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function planMemoryNotesMigration(input: MemoryNotesMigrationInput): MemoryNotesMigrationPlan | null {
  const existing = new Set(input.existingNotes);
  const writes: MemoryNotesMigrationWrite[] = [];
  const push = (file: string, draft: MemoryNoteDraft): void => {
    if (existing.has(file)) return;
    existing.add(file);
    writes.push({ file, content: serializeMemoryNote(draft) });
  };

  for (const [file, description] of parseIndexLines(input.indexRaw ?? "")) {
    push(file, {
      title: noteTitleFromFile(file),
      summary: description,
      scope: "machine",
      state: "unverified",
      checked: null,
      sources: [],
      pinned: false,
      body: input.detailFiles[file] ?? "",
    });
  }

  const legacyTargets = [
    { target: "memory", raw: input.memoryRaw, scope: "machine" },
    { target: "user", raw: input.userRaw, scope: "user" },
  ] as const;

  for (const { target, raw, scope } of legacyTargets) {
    splitLegacyEntries(raw ?? "").forEach((entry, index) => {
      push(`${target}-legacy-${index + 1}.md`, {
        title: normalizeOneLine(entry.split("\n")[0] ?? "") || `${target} legacy ${index + 1}`,
        summary: clampMemorySummary(entry),
        scope,
        state: "unverified",
        checked: null,
        sources: [],
        pinned: false,
        body: entry,
      });
    });
  }

  const archives: MemoryNotesMigrationArchive[] = [];
  for (const name of Object.keys(input.detailFiles)) {
    archives.push({ from: name, to: `${name}${MEMORY_ARCHIVE_SUFFIX}` });
  }
  if (input.indexRaw !== null) {
    archives.push({ from: "INDEX.md", to: `INDEX.md${MEMORY_ARCHIVE_SUFFIX}` });
  }
  for (const name of LEGACY_SOURCES) {
    const raw = name === "MEMORY.md" ? input.memoryRaw : input.userRaw;
    if (raw !== null) archives.push({ from: name, to: `${name}${MEMORY_ARCHIVE_SUFFIX}` });
  }

  if (writes.length === 0 && archives.length === 0) return null;
  return { writes, archives };
}
