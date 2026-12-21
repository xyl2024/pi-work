export type SystemPromptSegment =
  | { kind: "base"; start: number; end: number; text: string }
  | { kind: "agents"; path: string; start: number; end: number; text: string };

export type BasePromptBlock = {
  anchor: string | null;
  start: number;
  end: number;
  text: string;
};

export type SystemPromptLeafKind = "base" | "skills" | "agents";

export interface SystemPromptLeaf {
  id: string;
  kind: SystemPromptLeafKind;
  start: number;
  end: number;
  text: string;
  path?: string;
}

const SECTION_ANCHORS: Record<string, string> = {
  tools: "available-tools",
  rules: "guidelines",
  docs: "pi-docs",
  addendum: "append",
  memory: "memory",
  skills: "skills",
  cwd: "cwd",
};

const SECTION_RE = /<(tools|rules|docs|addendum|memory|skills|cwd|injected_[a-z0-9_-]+)>\n([\s\S]*?)\n<\/\1>/g;

const NESTED_MEMORY_RE = /<memory>\n([\s\S]*?)\n<\/memory>/;

const LEGACY_ADDENDUM_HEADING_RE =
  /^## (?:Tool ask_user_questions guidelines|ask_user_questions 工具使用指南|Subagent tool `subagent`|子代理工具 `subagent`|Visual replies \(pi_work_ui\)|可视化回复（pi_work_ui）)$/gm;

function legacyAddendumAnchor(heading: string): string {
  return heading.startsWith("## Visual") || heading.startsWith("## 可视化回复") ? "visual-replies" : "session-tools";
}

const PROJECT_CONTEXT_WRAPPER_RE = /<project_context>\n|\n<\/project_context>/g;

const PROJECT_INSTRUCTIONS_RE = /<project_instructions path="([^"]+)">([\s\S]*?)<\/project_instructions>/g;

const PROJECT_CONTEXT_RE = /<project_context>\n([\s\S]*?)\n<\/project_context>/g;

export function splitSystemPrompt(systemPrompt: string): SystemPromptSegment[] {
  const segments: SystemPromptSegment[] = [];
  const pushBase = (start: number, end: number) => {
    if (end <= start) return;
    const last = segments[segments.length - 1];
    if (last && last.kind === "base" && last.end === start) {
      last.end = end;
      last.text = systemPrompt.slice(last.start, end);
      return;
    }
    segments.push({ kind: "base", start, end, text: systemPrompt.slice(start, end) });
  };

  let cursor = 0;
  PROJECT_CONTEXT_RE.lastIndex = 0;
  let section: RegExpExecArray | null;
  while ((section = PROJECT_CONTEXT_RE.exec(systemPrompt)) !== null) {
    const sectionEnd = section.index + section[0].length;
    const contentStart = section.index + "<project_context>\n".length;
    pushBase(cursor, contentStart);

    const content = section[1];
    let innerCursor = contentStart;
    PROJECT_INSTRUCTIONS_RE.lastIndex = 0;
    let inner: RegExpExecArray | null;
    while ((inner = PROJECT_INSTRUCTIONS_RE.exec(content)) !== null) {
      const start = contentStart + inner.index;
      const end = start + inner[0].length;
      pushBase(innerCursor, start);
      segments.push({
        kind: "agents",
        path: inner[1],
        start,
        end,
        text: inner[2].replace(/^\n+|\n+$/g, ""),
      });
      innerCursor = end;
    }
    pushBase(innerCursor, sectionEnd);
    cursor = sectionEnd;
  }
  pushBase(cursor, systemPrompt.length);
  return segments;
}

export function splitBaseBlocks(text: string, offset = 0): BasePromptBlock[] {
  const blocks: BasePromptBlock[] = [];
  const pushFiller = (start: number, end: number) => {
    if (end <= start) return;
    blocks.push({
      anchor: null,
      start: offset + start,
      end: offset + end,
      text: text.slice(start, end).replace(PROJECT_CONTEXT_WRAPPER_RE, ""),
    });
  };

  const pushBlock = (anchor: string | null, start: number, end: number, text: string) => {
    blocks.push({
      anchor,
      start: offset + start,
      end: offset + end,
      text,
    });
  };

  const pushAddendumText = (
    text: string,
    textStart: number,
    outerStart: number,
    outerEnd: number,
    pushBlock: (anchor: string | null, start: number, end: number, text: string) => void,
  ) => {
    const headings: RegExpExecArray[] = [];
    LEGACY_ADDENDUM_HEADING_RE.lastIndex = 0;
    let heading: RegExpExecArray | null;
    while ((heading = LEGACY_ADDENDUM_HEADING_RE.exec(text)) !== null) headings.push(heading);
    if (headings.length === 0) {
      pushBlock("append", outerStart, outerEnd, text);
      return;
    }
    const pieces: { anchor: string; start: number; end: number; text: string }[] = [];
    const head = text.slice(0, headings[0].index);
    if (head.trim()) {
      pieces.push({ anchor: "append", start: textStart, end: textStart + headings[0].index, text: head });
    }
    headings.forEach((current, index) => {
      const blockStart = current.index;
      const blockEnd = index + 1 < headings.length ? headings[index + 1].index : text.length;
      const blockText = text.slice(blockStart, blockEnd);
      if (!blockText.trim()) return;
      pieces.push({
        anchor: legacyAddendumAnchor(current[0]),
        start: textStart + blockStart,
        end: textStart + blockEnd,
        text: blockText,
      });
    });
    if (pieces.length === 0) return;
    pieces[0].start = outerStart;
    pieces[pieces.length - 1].end = outerEnd;
    for (const piece of pieces) pushBlock(piece.anchor, piece.start, piece.end, piece.text);
  };

  SECTION_RE.lastIndex = 0;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = SECTION_RE.exec(text)) !== null) {
    const start = match.index;
    pushFiller(cursor, start);
    const body = match[2];
    const bodyStart = start + match[1].length + 3;
    const memory = match[1] === "addendum" ? NESTED_MEMORY_RE.exec(body) : null;
    if (!memory) {
      if (match[1] === "addendum") {
        pushAddendumText(body, bodyStart, start, start + match[0].length, pushBlock);
      } else {
        const anchor = SECTION_ANCHORS[match[1]] ?? match[1];
        pushBlock(anchor, start, start + match[0].length, body);
      }
      cursor = start + match[0].length;
      continue;
    }
    const memoryBodyStart = bodyStart + memory.index;
    const memoryBodyEnd = memoryBodyStart + memory[1].length;
    const head = body.slice(0, memory.index);
    const tail = body.slice(memory.index + memory[0].length);
    if (head.trim()) pushAddendumText(head, bodyStart, bodyStart, memoryBodyStart, pushBlock);
    pushBlock("memory", memoryBodyStart, memoryBodyEnd, memory[1]);
    if (tail.trim()) {
      const tailStart = bodyStart + memory.index + memory[0].length;
      pushAddendumText(tail, tailStart, tailStart, bodyStart + body.length, pushBlock);
    }
    cursor = start + match[0].length;
  }
  pushFiller(cursor, text.length);
  return blocks;
}

export function splitSystemPromptLeaves(systemPrompt: string): SystemPromptLeaf[] {
  const leaves: SystemPromptLeaf[] = [];
  const push = (leaf: SystemPromptLeaf) => {
    if (leaf.end > leaf.start) leaves.push(leaf);
  };

  for (const segment of splitSystemPrompt(systemPrompt)) {
    if (segment.kind === "agents") {
      push({
        id: `agents:${segment.path}`,
        kind: "agents",
        start: segment.start,
        end: segment.end,
        text: segment.text,
        path: segment.path,
      });
      continue;
    }
    for (const block of splitBaseBlocks(segment.text, segment.start)) {
      if (block.anchor === "skills") {
        push({
          id: "skills",
          kind: "skills",
          start: block.start,
          end: block.end,
          text: block.text,
        });
        continue;
      }
      push({
        id: block.anchor ?? `base:${leaves.length}`,
        kind: "base",
        start: block.start,
        end: block.end,
        text: block.text,
      });
    }
  }
  return leaves;
}

export const PI_PREAMBLE =
  "You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.";

export const ADDITIONAL_TOOLS_NOTE = "Additional tools may be available.";

export type SystemPromptSegmentChangeStatus = "added" | "updated" | "removed";

export interface SystemPromptSegmentRef {
  id: string;
  labelKey?: string;
  label?: string;
  mono: boolean;
  injection?: boolean;
}

export interface SystemPromptSegmentChange extends SystemPromptSegmentRef {
  status: SystemPromptSegmentChangeStatus;
}

export interface StructuredSystemPromptSegment {
  id: string;
  text: string;
  labelKey?: string;
  label?: string;
  mono?: boolean;
  injection?: boolean;
}

export interface SystemPromptSnapshotSegment extends SystemPromptSegmentRef {
  text: string;
}

export const WHOLE_PROMPT_SEGMENT_ID = "prompt";

export const SYSTEM_PROMPT_SEGMENT_LABEL_KEYS = {
  [WHOLE_PROMPT_SEGMENT_ID]: "System prompt",
  prefix: "System prompt prefix",
  base: "Pi base prompt",
  "available-tools": "Available tools",
  guidelines: "Guidelines",
  "pi-docs": "Pi documentation",
  append: "Append",
  memory: "Memory",
  "memory-guidance": "Memory guidance",
  "memory-digest": "Memory digest",
  cwd: "Current working directory",
  skills: "Skills",
  role: "Role",
  override: "Override content",
  "append-system": "Append system prompt",
  sandbox: "Sandbox",
  "session-tools": "Session tools",
  "visual-replies": "Interface cards",
} as const;

export type SystemPromptSegmentId = keyof typeof SYSTEM_PROMPT_SEGMENT_LABEL_KEYS;

const DECLARED_LABEL_KEYS = new Set<string>(Object.values(SYSTEM_PROMPT_SEGMENT_LABEL_KEYS));

export function systemPromptSegmentLabel(
  segment: Pick<SystemPromptSegmentRef, "id" | "labelKey" | "label">,
  t: (key: string) => string,
): string {
  if (segment.label !== undefined) return segment.label;
  if (segment.id.startsWith("agents:")) return segment.id.slice("agents:".length);
  if (segment.labelKey !== undefined && DECLARED_LABEL_KEYS.has(segment.labelKey)) return t(segment.labelKey);
  return segment.labelKey ?? segment.id;
}

const PI_BASE_SECTION_IDS = ["available-tools", "guidelines", "pi-docs"];

const SECTION_WRAPPER_RE =
  /<\/?(?:tools|rules|docs|addendum|memory|skills|cwd|project_context|project_instructions|injected_[a-z0-9_-]+)(?:\s[^>]*)?>/g;

interface PromptSpan {
  start: number;
  end: number;
}

function segmentRef(id: string, overrides: { labelKey?: string; label?: string } = {}): SystemPromptSegmentRef {
  if (id.startsWith("agents:")) {
    return { id, labelKey: overrides.labelKey ?? id.slice("agents:".length), mono: true };
  }
  if (overrides.label !== undefined) return { id, label: overrides.label, mono: false };
  const labelKey = overrides.labelKey ?? SYSTEM_PROMPT_SEGMENT_LABEL_KEYS[id as SystemPromptSegmentId] ?? id;
  return { id, labelKey, mono: false };
}

function normalizePromptText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function spanOverlaps(a: PromptSpan, b: PromptSpan): boolean {
  return a.start < b.end && a.end > b.start;
}

function subtractSpans(span: PromptSpan, covered: readonly PromptSpan[]): PromptSpan[] {
  const overlapping = covered.filter((item) => spanOverlaps(item, span)).sort((a, b) => a.start - b.start);
  const result: PromptSpan[] = [];
  let cursor = span.start;
  for (const item of overlapping) {
    if (item.start > cursor) result.push({ start: cursor, end: Math.min(item.start, span.end) });
    cursor = Math.max(cursor, item.end);
    if (cursor >= span.end) break;
  }
  if (cursor < span.end) result.push({ start: cursor, end: span.end });
  return result;
}

function locateStructuredSegment(systemPrompt: string, text: string, used: readonly PromptSpan[]): PromptSpan | null {
  let from = 0;
  while (from <= systemPrompt.length - text.length) {
    const index = systemPrompt.indexOf(text, from);
    if (index === -1) return null;
    const span = { start: index, end: index + text.length };
    if (!used.some((item) => spanOverlaps(item, span))) return span;
    from = index + 1;
  }
  return null;
}

export function buildSystemPromptSnapshot(
  systemPrompt: string,
  structured: readonly StructuredSystemPromptSegment[] = [],
): SystemPromptSnapshotSegment[] {
  const used: PromptSpan[] = [];
  const entries: { start: number; segment: SystemPromptSnapshotSegment }[] = [];
  const structuredIds = new Set<string>();

  for (const item of structured) {
    if (!item.text) continue;
    const normalized = normalizePromptText(item.text);
    if (!normalized) continue;
    const span = locateStructuredSegment(systemPrompt, item.text, used);
    if (!span) continue;
    used.push(span);
    structuredIds.add(item.id);
    const ref = segmentRef(item.id, { labelKey: item.labelKey, label: item.label });
    entries.push({
      start: span.start,
      segment: {
        ...ref,
        ...(item.injection ? { injection: true } : {}),
        text: normalized,
      },
    });
  }

  const leaves = splitSystemPromptLeaves(systemPrompt);
  const wholePrompt = !leaves.some((leaf) => PI_BASE_SECTION_IDS.includes(leaf.id));
  const folded = new Map<string, { start: number; text: string; ref: SystemPromptSegmentRef }>();

  for (const leaf of leaves) {
    const id = leaf.id.startsWith("base:") ? (wholePrompt ? WHOLE_PROMPT_SEGMENT_ID : "base") : leaf.id;
    if (structuredIds.has(id)) continue;
    const leafSpan = { start: leaf.start, end: leaf.end };
    const overlaps = used.some((item) => spanOverlaps(item, leafSpan));
    const spans = overlaps ? subtractSpans(leafSpan, used) : [leafSpan];
    const rawText = overlaps
      ? spans
          .map((span) => systemPrompt.slice(span.start, span.end))
          .join(" ")
          .replace(SECTION_WRAPPER_RE, " ")
      : leaf.text;
    const text = normalizePromptText(rawText);
    if (!text) continue;
    const start = spans[0]?.start ?? leaf.start;
    const existing = folded.get(id);
    if (existing) {
      existing.text = `${existing.text} ${text}`;
      existing.start = Math.min(existing.start, start);
    } else {
      folded.set(id, { start, text, ref: segmentRef(id) });
    }
  }

  for (const value of folded.values()) {
    entries.push({ start: value.start, segment: { ...value.ref, text: value.text } });
  }

  return entries.sort((a, b) => a.start - b.start).map((entry) => entry.segment);
}

export function diffSystemPromptSnapshotSegments(
  before: readonly SystemPromptSnapshotSegment[],
  after: readonly SystemPromptSnapshotSegment[],
): SystemPromptSegmentChange[] {
  const beforeById = new Map(before.map((segment) => [segment.id, segment.text]));
  const afterIds = new Set(after.map((segment) => segment.id));
  const changes: SystemPromptSegmentChange[] = [];
  for (const segment of after) {
    const previous = beforeById.get(segment.id);
    const ref = snapshotSegmentRef(segment);
    if (previous === undefined) changes.push({ ...ref, status: "added" });
    else if (previous !== segment.text) changes.push({ ...ref, status: "updated" });
  }
  for (const segment of before) {
    if (afterIds.has(segment.id)) continue;
    changes.push({ ...snapshotSegmentRef(segment), status: "removed" });
  }
  return changes;
}

export function snapshotSegmentRef(segment: SystemPromptSnapshotSegment): SystemPromptSegmentRef {
  return {
    id: segment.id,
    ...(segment.labelKey !== undefined ? { labelKey: segment.labelKey } : {}),
    ...(segment.label !== undefined ? { label: segment.label } : {}),
    mono: segment.mono,
    ...(segment.injection ? { injection: true } : {}),
  };
}

export function listSystemPromptSegments(
  systemPrompt: string,
  structured: readonly StructuredSystemPromptSegment[] = [],
): SystemPromptSegmentRef[] {
  return buildSystemPromptSnapshot(systemPrompt, structured).map(({ id, labelKey, label, mono }) => ({
    id,
    ...(labelKey !== undefined ? { labelKey } : {}),
    ...(label !== undefined ? { label } : {}),
    mono,
  }));
}

export function diffSystemPromptSnapshots(before: string, after: string): SystemPromptSegmentChange[] {
  return diffSystemPromptSnapshotSegments(buildSystemPromptSnapshot(before), buildSystemPromptSnapshot(after));
}

function sectionRe(name: string): RegExp {
  return new RegExp(`\\n*<${name}>\\n([\\s\\S]*?)\\n</${name}>`, "g");
}

export function dropSystemPromptSection(prompt: string, name: string): string {
  return prompt.replace(sectionRe(name), "");
}

function rewriteSystemPromptSection(prompt: string, name: string, render: (body: string) => string): string {
  return prompt.replace(sectionRe(name), (_match, body: string) => `\n\n${render(body)}\n`);
}

export function stripDefaultSystemPromptSections(prompt: string): string {
  let out = prompt
    .replace(new RegExp(`^${PI_PREAMBLE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`), "")
    .replace(`\n${ADDITIONAL_TOOLS_NOTE}`, "");
  out = dropSystemPromptSection(out, "docs");
  out = rewriteSystemPromptSection(out, "tools", (body) => `Available tools:\n${body}`);
  out = rewriteSystemPromptSection(out, "rules", (body) => `Guidelines:\n${body}`);
  out = rewriteSystemPromptSection(out, "cwd", (body) => `Current working directory: ${body}`);
  for (const name of ["addendum", "memory", "project_context", "skills"]) {
    out = rewriteSystemPromptSection(out, name, (body) => body);
  }
  return out.trim();
}
