import {
  isAllowedMemoryNoteFileName,
  memoryNoteDraftProblems,
  MEMORY_NOTES_DIR_NAME,
  type MemoryNote,
  type MemoryNoteDraft,
} from "./memory-note";

export const MEMORY_DREAMS_DIR_NAME = "dreams";
export const MEMORY_DREAM_WORK_DIR_NAME = ".dream";
export const MEMORY_DREAM_LOCK_FILE_NAME = ".dream.lock";
export const MEMORY_DREAM_PLAN_FILE_NAME = "plan.json";
export const MEMORY_DREAM_STALE_DAYS = 90;

export interface MemoryDreamLimits {
  durationMs: number;
  tokens: number;
  touchedNotes: number;
}

export const MEMORY_DREAM_LIMITS: MemoryDreamLimits = {
  durationMs: 20 * 60_000,
  tokens: 400_000,
  touchedNotes: 12,
};

export const MEMORY_DREAM_STALE_RENEW_MS = 90_000;

export const MEMORY_DREAM_ACTIONS = ["revise", "extract", "merge", "demote", "link", "archive"] as const;

export type MemoryDreamAction = (typeof MEMORY_DREAM_ACTIONS)[number];

export const MEMORY_DREAM_ACTION_LABEL: Record<MemoryDreamAction, string> = {
  revise: "Revise",
  extract: "Extract",
  merge: "Merge",
  demote: "Demote",
  link: "Link",
  archive: "Archive",
};

export type MemoryDreamRunStatus = "running" | "success" | "unfinished" | "error";

export interface MemoryDreamRun {
  id: string;
  startedAt: number;
  endedAt: number | null;
  status: MemoryDreamRunStatus;
  sessionId: string | null;
  recordPath: string | null;
  error: string | null;
  durationMs: number | null;
  tokens: number | null;
  touched: number | null;
}

export interface MemoryDreamRunPatch {
  endedAt: number;
  status: MemoryDreamRunStatus;
  sessionId: string | null;
  recordPath: string | null;
  error: string | null;
  durationMs: number;
  tokens: number;
  touched: number;
}

export interface MemoryDreamStore {
  startRun(run: MemoryDreamRun): void;
  finishRun(id: string, patch: MemoryDreamRunPatch): void;
  listRuns(limit: number): MemoryDreamRun[];
  getRun(id: string): MemoryDreamRun | null;
  lastFinishedAt(): string | null;
}

export interface MemoryDreamSessionRef {  sessionId: string;
  title: string;
  path: string;
  updatedAt: string;
}

export interface MemoryDreamWindow {
  sessions: MemoryDreamSessionRef[];
  unverified: string[];
  stale: string[];
}

export interface MemoryDreamWindowInput {
  sessions: readonly MemoryDreamSessionRef[];
  notes: readonly MemoryNote[];
  since: string | null;
  now: Date;
  staleDays?: number;
  sessionsLimit?: number;
}

export const MEMORY_DREAM_SESSIONS_LIMIT = 40;

function isAfter(iso: string, since: string): boolean {
  const at = Date.parse(iso);
  const from = Date.parse(since);
  if (Number.isNaN(at) || Number.isNaN(from)) return true;
  return at > from;
}

function staleCutoff(now: Date, staleDays: number): string {
  const cutoff = new Date(now.getTime() - staleDays * 24 * 60 * 60 * 1000);
  return cutoff.toISOString().slice(0, 10);
}

export function selectMemoryDreamWindow(input: MemoryDreamWindowInput): MemoryDreamWindow {
  const limit = input.sessionsLimit ?? MEMORY_DREAM_SESSIONS_LIMIT;
  const cutoff = staleCutoff(input.now, input.staleDays ?? MEMORY_DREAM_STALE_DAYS);
  const sessions = input.sessions
    .filter((session) => input.since === null || isAfter(session.updatedAt, input.since))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, limit);
  const unverified = input.notes
    .filter((note) => note.state === "unverified")
    .map((note) => note.file)
    .sort((left, right) => left.localeCompare(right));
  const stale = input.notes
    .filter((note) => note.checked !== null && note.checked < cutoff)
    .map((note) => note.file)
    .sort((left, right) => left.localeCompare(right));
  return { sessions, unverified, stale };
}

export interface MemoryDreamChange {
  action: MemoryDreamAction;
  file: string;
  reason: string;
  note: MemoryNoteDraft | null;
}

export interface MemoryDreamSkip {
  file: string;
  reason: string;
}

export interface MemoryDreamGap {
  action: MemoryDreamAction;
  reason: string;
}

export interface MemoryDreamPlan {
  summary: string;
  changes: MemoryDreamChange[];
  skipped: MemoryDreamSkip[];
  notDone: MemoryDreamGap[];
}

export type MemoryDreamPlanRead =
  | { plan: MemoryDreamPlan; problems: string[] }
  | { plan: null; problems: string[] };

const SOURCE_PATTERN = /^[^:\s]+:[^:\s]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAction(value: unknown): value is MemoryDreamAction {
  return typeof value === "string" && (MEMORY_DREAM_ACTIONS as readonly string[]).includes(value);
}

function nonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function readSources(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const sources: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !SOURCE_PATTERN.test(entry.trim())) return null;
    sources.push(entry.trim());
  }
  return sources;
}

function readDraft(value: unknown): MemoryNoteDraft | null {
  if (!isRecord(value)) return null;
  const { title, summary, scope, state, checked, pinned, body } = value;
  if (typeof title !== "string" || typeof summary !== "string" || typeof scope !== "string") return null;
  if (typeof state !== "string" || typeof pinned !== "boolean" || typeof body !== "string") return null;
  if (checked !== null && checked !== undefined && typeof checked !== "string") return null;
  const sources = readSources(value.sources);
  if (sources === null) return null;
  const draft: MemoryNoteDraft = {
    title,
    summary,
    scope,
    state: state as MemoryNoteDraft["state"],
    checked: (checked ?? null) as string | null,
    sources,
    pinned,
    body,
  };
  return memoryNoteDraftProblems(draft).length === 0 ? draft : null;
}

function readChange(value: unknown, problems: string[], index: number): MemoryDreamChange | null {
  const label = `change ${index + 1}`;
  if (!isRecord(value)) {
    problems.push(`${label}: not an object`);
    return null;
  }
  if (!isAction(value.action)) {
    problems.push(`${label}: unknown action ${String(value.action)}`);
    return null;
  }
  const file = typeof value.file === "string" ? value.file.trim() : "";
  if (!isAllowedMemoryNoteFileName(file)) {
    problems.push(`${label}: invalid note file ${JSON.stringify(value.file)}`);
    return null;
  }
  const reason = nonEmpty(value.reason);
  if (reason === null) {
    problems.push(`${label} (${file}): reason missing`);
    return null;
  }
  if (value.action === "archive") {
    if (value.note !== undefined && value.note !== null) {
      problems.push(`${label} (${file}): archive is a move, a note body is not allowed`);
      return null;
    }
    return { action: "archive", file, reason, note: null };
  }
  const draft = readDraft(value.note);
  if (draft === null) {
    problems.push(`${label} (${file}): note is missing or invalid`);
    return null;
  }
  if (draft.sources.length === 0) {
    problems.push(`${label} (${file}): a change needs at least one source`);
    return null;
  }
  return { action: value.action, file, reason, note: draft };
}

export function parseMemoryDreamPlan(raw: unknown): MemoryDreamPlanRead {
  if (!isRecord(raw)) return { plan: null, problems: ["plan is not an object"] };
  const problems: string[] = [];
  const changes: MemoryDreamChange[] = [];
  const seen = new Set<string>();

  const rawChanges = raw.changes === undefined ? [] : raw.changes;
  if (!Array.isArray(rawChanges)) return { plan: null, problems: ["changes is not a list"] };
  rawChanges.forEach((entry, index) => {
    const change = readChange(entry, problems, index);
    if (change === null) return;
    if (seen.has(change.file)) {
      problems.push(`${change.file}: changed twice in one plan`);
      return;
    }
    seen.add(change.file);
    changes.push(change);
  });

  const skipped: MemoryDreamSkip[] = [];
  const rawSkipped = raw.skipped === undefined ? [] : raw.skipped;
  if (!Array.isArray(rawSkipped)) return { plan: null, problems: [...problems, "skipped is not a list"] };
  rawSkipped.forEach((entry, index) => {
    if (!isRecord(entry)) {
      problems.push(`skipped ${index + 1}: not an object`);
      return;
    }
    const file = typeof entry.file === "string" ? entry.file.trim() : "";
    const reason = nonEmpty(entry.reason);
    if (!isAllowedMemoryNoteFileName(file) || reason === null) {
      problems.push(`skipped ${index + 1}: needs a note file and a reason`);
      return;
    }
    skipped.push({ file, reason });
  });

  const notDone: MemoryDreamGap[] = [];
  const rawNotDone = raw.notDone === undefined ? [] : raw.notDone;
  if (!Array.isArray(rawNotDone)) return { plan: null, problems: [...problems, "notDone is not a list"] };
  rawNotDone.forEach((entry, index) => {
    if (!isRecord(entry) || !isAction(entry.action)) {
      problems.push(`notDone ${index + 1}: needs a known action`);
      return;
    }
    const reason = nonEmpty(entry.reason);
    if (reason === null) {
      problems.push(`notDone ${entry.action}: reason missing`);
      return;
    }
    notDone.push({ action: entry.action, reason });
  });

  const covered = new Set<MemoryDreamAction>([
    ...changes.map((change) => change.action),
    ...notDone.map((gap) => gap.action),
  ]);
  for (const action of MEMORY_DREAM_ACTIONS) {
    if (!covered.has(action)) problems.push(`${action}: neither done nor reported as skipped`);
  }

  const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
  return { plan: { summary, changes, skipped, notDone }, problems };
}

export interface MemoryDreamRecordInput {
  runId: string;
  startedAt: number;
  endedAt: number;
  status: MemoryDreamRunStatus;
  sessionId: string | null;
  window: MemoryDreamWindow;
  changes: readonly MemoryDreamChange[];
  skipped: readonly MemoryDreamSkip[];
  notDone: readonly MemoryDreamGap[];
  notes: string;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function changeLine(change: MemoryDreamChange): string {
  const sources = change.note?.sources.join(", ") ?? "";
  const parts = [`- ${change.action} ${MEMORY_NOTES_DIR_NAME}/${change.file} — ${change.reason}`];
  if (sources !== "") parts[0] = `${parts[0]} — ${sources}`;
  return parts[0];
}

export function renderMemoryDreamRecord(input: MemoryDreamRecordInput): string {
  const lines = [
    `# Memory dream ${input.runId}`,
    "",
    `- started: ${iso(input.startedAt)}`,
    `- ended: ${iso(input.endedAt)}`,
    `- status: ${input.status}`,
    `- session: ${input.sessionId ?? "none"}`,
    `- window: ${input.window.sessions.length} sessions, ${input.window.unverified.length} unverified, ${input.window.stale.length} stale`,
    "",
    "## Changes",
    "",
    ...(input.changes.length === 0 ? ["- none"] : input.changes.map(changeLine)),
    "",
    "## Skipped",
    "",
    ...(input.skipped.length === 0
      ? ["- none"]
      : input.skipped.map((skip) => `- ${MEMORY_NOTES_DIR_NAME}/${skip.file} — ${skip.reason}`)),
    "",
    "## Not done",
    "",
    ...(input.notDone.length === 0
      ? ["- none"]
      : input.notDone.map((gap) => `- ${gap.action} — ${gap.reason}`)),
  ];
  const notes = input.notes.trim();
  if (notes !== "") lines.push("", "## Notes", "", notes);
  return `${lines.join("\n")}\n`;
}

export interface MemoryDreamRecordView {
  runId: string;
  changes: Array<{ action: MemoryDreamAction; file: string; reason: string; sources: string[] }>;
  skipped: MemoryDreamSkip[];
  notDone: MemoryDreamGap[];
}

const SOURCE_LIST_PATTERN = /^[^:\s]+:[^:\s]+(\s*,\s*[^:\s]+:[^:\s]+)*$/;

function splitRecordLine(line: string): { head: string; reason: string; sources: string[] } | null {
  const body = line.replace(/^-\s+/, "").trim();
  const segments = body.split(" — ");
  if (segments.length < 2) return null;
  const sources = segments.length > 2 && SOURCE_LIST_PATTERN.test(segments[segments.length - 1])
    ? segments[segments.length - 1].split(",").map((entry) => entry.trim())
    : [];
  const reason = (sources.length > 0 ? segments.slice(1, -1) : segments.slice(1)).join(" — ");
  return { head: segments[0].trim(), reason, sources };
}

function sectionLines(text: string, heading: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).filter((line) => line.trim().startsWith("- "));
}

export function parseMemoryDreamRecord(runId: string, text: string): MemoryDreamRecordView {
  const changes: MemoryDreamRecordView["changes"] = [];
  for (const line of sectionLines(text, "Changes")) {
    const split = splitRecordLine(line);
    if (split === null) continue;
    const [action, ...fileParts] = split.head.split(/\s+/);
    if (!isAction(action)) continue;
    const file = fileParts.join(" ").replace(`${MEMORY_NOTES_DIR_NAME}/`, "");
    if (!isAllowedMemoryNoteFileName(file)) continue;
    changes.push({ action, file, reason: split.reason, sources: split.sources });
  }

  const skipped: MemoryDreamSkip[] = [];
  for (const line of sectionLines(text, "Skipped")) {
    const split = splitRecordLine(line);
    if (split === null) continue;
    const file = split.head.replace(`${MEMORY_NOTES_DIR_NAME}/`, "");
    if (!isAllowedMemoryNoteFileName(file)) continue;
    skipped.push({ file, reason: split.reason });
  }

  const notDone: MemoryDreamGap[] = [];
  for (const line of sectionLines(text, "Not done")) {
    const split = splitRecordLine(line);
    if (split === null || !isAction(split.head)) continue;
    notDone.push({ action: split.head, reason: split.reason });
  }

  return { runId, changes, skipped, notDone };
}

export interface MemoryDreamLimitHits {
  duration: boolean;
  tokens: boolean;
  touched: boolean;
}

export function memoryDreamLimitHits(input: {
  durationMs: number;
  tokens: number;
  touched: number;
  limits?: MemoryDreamLimits;
}): MemoryDreamLimitHits {
  const limits = input.limits ?? MEMORY_DREAM_LIMITS;
  return {
    duration: input.durationMs >= limits.durationMs,
    tokens: input.tokens >= limits.tokens,
    touched: input.touched >= limits.touchedNotes,
  };
}

export type MemoryDreamTurnStatus = "completed" | "failed" | "timeout" | "interrupted" | "aborted" | "cancelled";

export interface MemoryDreamEnd {
  status: MemoryDreamRunStatus;
  error: string | null;
}

export function toMemoryDreamEnd(input: {
  turnStatus: MemoryDreamTurnStatus;
  problems: readonly string[];
  hits: MemoryDreamLimitHits;
}): MemoryDreamEnd {
  const reasons: string[] = [];
  if (input.hits.duration) reasons.push("duration limit reached");
  if (input.hits.tokens) reasons.push("token limit reached");
  if (input.hits.touched) reasons.push("note limit reached");
  const problemText = input.problems.length === 0 ? null : input.problems.join("; ");
  if (input.turnStatus === "timeout") {
    return { status: "unfinished", error: ["dream session timed out", ...reasons].join("; ") };
  }
  if (input.turnStatus !== "completed") {
    return { status: "error", error: problemText ?? `dream session ${input.turnStatus}` };
  }
  if (problemText !== null) return { status: "unfinished", error: problemText };
  if (reasons.length > 0) return { status: "unfinished", error: reasons.join("; ") };
  return { status: "success", error: null };
}

export function renderMemoryDreamPrompt(input: {
  memoryDir: string;
  workDir: string;
  planPath: string;
  window: MemoryDreamWindow;
  limits?: MemoryDreamLimits;
}): string {
  const limits = input.limits ?? MEMORY_DREAM_LIMITS;
  const notesDir = `${input.memoryDir}/${MEMORY_NOTES_DIR_NAME}`;
  const sessionLines =
    input.window.sessions.length === 0
      ? ["- none"]
      : input.window.sessions.map(
          (session) => `- ${session.sessionId} (${session.updatedAt}) ${session.path} — ${session.title}`,
        );
  return [
    "Dream the memory notes. You cannot write notes: write one plan file, and it is applied for you.",
    "",
    `Notes: ${notesDir} and ${notesDir}/_archive (read them).`,
    `Dream records so far: ${input.memoryDir}/${MEMORY_DREAMS_DIR_NAME} (read them to avoid redoing work).`,
    `Write the plan to: ${input.planPath} (this is the only file you may write).`,
    "",
    "Input window:",
    `- Sessions changed since the last dream (${input.window.sessions.length}):`,
    ...sessionLines.map((line) => (line === "- none" ? line : `  ${line}`)),
    `- Notes awaiting verification (${input.window.unverified.length}): ${
      input.window.unverified.length === 0 ? "none" : input.window.unverified.join(", ")
    }`,
    `- Notes not checked for ${MEMORY_DREAM_STALE_DAYS} days (${input.window.stale.length}): ${
      input.window.stale.length === 0 ? "none" : input.window.stale.join(", ")
    }`,
    "",
    "Work through the window and check every claim against the transcripts. Nothing is deleted: a note leaves the digest only by being archived, and archiving keeps its body.",
    "",
    `Limits: at most ${limits.touchedNotes} notes touched, at most ${limits.tokens} tokens, at most ${Math.round(
      limits.durationMs / 60_000,
    )} minutes. Reaching one records the dream as unfinished; whatever you already planned is kept and the next dream continues.`,
    "",
    "Plan JSON:",
    "{",
    '  "summary": "one line about this dream",',
    '  "changes": [{ "action": "revise|extract|merge|demote|link|archive", "file": "note.md", "reason": "why", "note": { "title", "summary", "scope", "state", "checked", "sources": ["sessionId:entryId"], "pinned", "body" } }],',
    '  "skipped": [{ "file": "note.md", "reason": "why this window item was left alone" }],',
    '  "notDone": [{ "action": "merge", "reason": "why this action was not needed" }]',
    "}",
    "",
    "Rules the plan is checked against:",
    "- revise fixes a note against the transcript; extract writes a rule shared by several sessions; merge folds duplicates into one note and archives the rest; demote moves detail out of the summary into the body; link points dangling sources at the right entry; archive moves a refuted or duplicate note to _archive.",
    '- Every note change carries a "note" with the full new content and at least one source "sessionId:entryId"; every change and skip carries a reason.',
    "- An archive change has no note body: it only moves the file.",
    `- Each of the six actions must either appear in "changes" or be listed in "notDone" with a reason.`,
    "- A note without sources stays unverified; checked is YYYY-MM-DD and means the date you last matched the note against a transcript.",
    "- Fill every field of a note you touch; the body stays under 2000 characters and the summary under 120.",
  ].join("\n");
}

export interface MemoryDreamsResponse {
  running: { runId: string; startedAt: number } | null;
  last: MemoryDreamRun | null;
  next: string | null;
  runs: MemoryDreamRun[];
}

export interface MemoryDreamRunResponse {
  run: MemoryDreamRun;
  record: MemoryDreamRecordView | null;
  text: string | null;
}

export interface MemoryDreamStartResponse {
  started: boolean;
  runId: string | null;
  runningSince: number | null;
}
