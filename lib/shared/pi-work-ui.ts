export const PI_WORK_UI_REPLY_MARKER = "[pi-work-ui reply]";

export interface PiWorkUiLimits {
  hardBytes: number;
  nodes: number;
  depth: number;
  children: number;
  series: number;
  points: number;
  compareItems: number;
  compareRows: number;
  options: number;
  steps: number;
  text: number;
  label: number;
  title: number;
}

export const PI_WORK_UI_LIMITS: PiWorkUiLimits = {
  hardBytes: 16384,
  nodes: 40,
  depth: 6,
  children: 16,
  series: 6,
  points: 60,
  compareItems: 4,
  compareRows: 8,
  options: 8,
  steps: 12,
  text: 2000,
  label: 200,
  title: 80,
};

export type PiWorkUiTone = "good" | "warn" | "bad" | "info" | "muted";

export type PiWorkUiTruncation =
  | { kind: "children"; limit: number }
  | { kind: "series"; limit: number }
  | { kind: "points"; limit: number }
  | { kind: "options"; limit: number }
  | { kind: "steps"; limit: number }
  | { kind: "items"; limit: number }
  | { kind: "rows"; limit: number };

export interface PiWorkUiTextNode {
  kind: "text";
  text: string;
  tone: PiWorkUiTone | null;
}

export interface PiWorkUiMetricNode {
  kind: "metric";
  label: string;
  value: string;
  tone: PiWorkUiTone | null;
  caption: string | null;
}

export interface PiWorkUiChartSeries {
  name: string | null;
  values: (number | null)[];
}

export interface PiWorkUiChartNode {
  kind: "chart";
  chartKind: "bar" | "hbar" | "line" | "donut";
  categories: string[];
  series: PiWorkUiChartSeries[];
  unit: string | null;
  caption: string | null;
}

export interface PiWorkUiCompareItem {
  title: string;
  badge: string | null;
  rows: [string, string][];
}

export interface PiWorkUiCompareNode {
  kind: "compare";
  items: PiWorkUiCompareItem[];
}

export type PiWorkUiStepStatus = "done" | "current" | "todo" | "failed";

export interface PiWorkUiStepItem {
  label: string;
  status: PiWorkUiStepStatus;
  detail: string | null;
}

export interface PiWorkUiStepsNode {
  kind: "steps";
  items: PiWorkUiStepItem[];
}

export interface PiWorkUiCalloutNode {
  kind: "callout";
  text: string;
  tone: PiWorkUiTone;
}

export interface PiWorkUiOptionItem {
  label: string;
  description: string | null;
}

export interface PiWorkUiOptionsNode {
  kind: "options";
  id: string;
  options: PiWorkUiOptionItem[];
  multi: boolean;
  freetext: string | true | null;
}

export interface PiWorkUiConfirmNode {
  kind: "confirm";
  id: string;
  confirmLabel: string | null;
  cancelLabel: string | null;
}

export interface PiWorkUiLayoutNode {
  kind: "stack" | "row";
  title: string | null;
  children: PiWorkUiNode[];
}

export type PiWorkUiNode =
  | PiWorkUiTextNode
  | PiWorkUiMetricNode
  | PiWorkUiChartNode
  | PiWorkUiCompareNode
  | PiWorkUiStepsNode
  | PiWorkUiCalloutNode
  | PiWorkUiOptionsNode
  | PiWorkUiConfirmNode
  | PiWorkUiLayoutNode;

export type PiWorkUiError =
  | { reason: "empty" }
  | { reason: "tooLarge" }
  | { reason: "invalidJson" }
  | { reason: "tooDeep"; path: string }
  | { reason: "schema"; path: string }
  | { reason: "unknownType"; path: string; type: string };

export type PiWorkUiParseResult =
  | { ok: true; root: PiWorkUiNode; truncations: PiWorkUiTruncation[] }
  | { ok: false; error: PiWorkUiError };

const TONE_ALIASES: Record<string, PiWorkUiTone> = {
  good: "good",
  success: "good",
  positive: "good",
  warn: "warn",
  warning: "warn",
  caution: "warn",
  bad: "bad",
  danger: "bad",
  error: "bad",
  negative: "bad",
  info: "info",
  note: "info",
  tip: "info",
  muted: "muted",
};

const CHART_KIND_ALIASES: Record<string, "bar" | "hbar" | "line" | "donut"> = {
  bar: "bar",
  column: "bar",
  columns: "bar",
  hbar: "hbar",
  barh: "hbar",
  horizontal: "hbar",
  line: "line",
  area: "line",
  spline: "line",
  donut: "donut",
  pie: "donut",
  doughnut: "donut",
  ring: "donut",
};

const STEP_STATUS_ALIASES: Record<string, PiWorkUiStepStatus> = {
  done: "done",
  completed: "done",
  complete: "done",
  success: "done",
  current: "current",
  active: "current",
  doing: "current",
  in_progress: "current",
  running: "current",
  todo: "todo",
  pending: "todo",
  waiting: "todo",
  failed: "failed",
  error: "failed",
  blocked: "failed",
};

class ParseBudget {
  nodes = 0;
  truncations: PiWorkUiTruncation[] = [];
}

function formatScalar(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value * 100) / 100;
    const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
    return text;
  }
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return String(value);
  return null;
}

function formatMetricValue(value: unknown): string | null {
  const raw = formatScalar(value);
  if (raw === null) return null;
  const num = typeof value === "number" ? value : Number(raw.replace(/[,\s]/g, ""));
  if (Number.isFinite(num)) {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(num);
  }
  return raw;
}

function relaxedJsonParse(source: string): unknown {
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/[^\n"]*$/gm, "$1");
  for (const candidate of [source, stripped]) {
    try {
      const direct = JSON.parse(candidate);
      if (direct && typeof direct === "object") return direct;
    } catch {
    }
  }
  const trailingFixed = stripped.replace(/,\s*([}\]])/g, "$1");
  try {
    return JSON.parse(trailingFixed);
  } catch {
    return undefined;
  }
}

function clampText(value: unknown, limit: number): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value.length > limit ? value.slice(0, limit) : value;
}

function objectEntries(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function truncate<T>(list: T[], limit: number, budget: ParseBudget, kind: PiWorkUiTruncation["kind"]): T[] {
  if (list.length <= limit) return list;
  budget.truncations.push({ kind, limit });
  return list.slice(0, limit);
}

function parseNode(raw: unknown, depth: number, path: string, budget: ParseBudget): PiWorkUiNode {
  if (depth > PI_WORK_UI_LIMITS.depth) throw { reason: "tooDeep", path };
  if (budget.nodes >= PI_WORK_UI_LIMITS.nodes) throw { reason: "schema", path };
  budget.nodes += 1;
  const obj = objectEntries(raw);
  if (!obj) throw { reason: "schema", path };
  const type = obj.type;
  if (type === "stack" || type === "row") return parseLayout(type, obj, depth, path, budget);
  if (type === "text") return parseText(obj, path);
  if (type === "metric") return parseMetric(obj, path);
  if (type === "chart") return parseChart(obj, path, budget);
  if (type === "compare") return parseCompare(obj, path, budget);
  if (type === "steps") return parseSteps(obj, path, budget);
  if (type === "callout") return parseCallout(obj, path);
  if (type === "options") return parseOptions(obj, path, budget);
  if (type === "confirm") return parseConfirm(obj);
  throw { reason: "unknownType", path: `${path}.type`, type: String(type) };
}

function parseLayout(
  kind: "stack" | "row",
  obj: Record<string, unknown>,
  depth: number,
  path: string,
  budget: ParseBudget,
): PiWorkUiLayoutNode {
  const list = Array.isArray(obj.children) ? obj.children : [];
  const children = truncate(list, PI_WORK_UI_LIMITS.children, budget, "children").map((child, i) =>
    parseNode(child, depth + 1, `${path}.children[${i}]`, budget),
  );
  return { kind, title: clampText(obj.title, PI_WORK_UI_LIMITS.title), children };
}

function parseText(obj: Record<string, unknown>, path: string): PiWorkUiTextNode {
  const text = clampText(obj.text, PI_WORK_UI_LIMITS.text);
  if (text === null) throw { reason: "schema", path: `${path}.text` };
  const tone = typeof obj.tone === "string" ? TONE_ALIASES[obj.tone] ?? null : null;
  return { kind: "text", text, tone: tone === "muted" ? "muted" : null };
}

function parseMetric(obj: Record<string, unknown>, path: string): PiWorkUiMetricNode {
  const label = clampText(obj.label, PI_WORK_UI_LIMITS.label);
  const value = formatMetricValue(obj.value);
  if (label === null || value === null) throw { reason: "schema", path };
  const tone = typeof obj.tone === "string" ? TONE_ALIASES[obj.tone] ?? null : null;
  const caption = clampText(obj.caption, PI_WORK_UI_LIMITS.label);
  return { kind: "metric", label, value, tone, caption };
}

function parseChartValues(source: unknown): (number | null)[] {
  const list = Array.isArray(source) ? source : [source];
  return list.map((entry) => {
    if (entry === null) return null;
    const num = typeof entry === "number" ? entry : Number(String(entry).replace(/[,\s%]/g, ""));
    return Number.isFinite(num) ? num : null;
  });
}

function parseChart(obj: Record<string, unknown>, path: string, budget: ParseBudget): PiWorkUiChartNode {
  const chartKind = typeof obj.kind === "string" ? CHART_KIND_ALIASES[obj.kind] ?? "bar" : "bar";
  const categories = (Array.isArray(obj.categories) ? obj.categories : [])
    .slice(0, PI_WORK_UI_LIMITS.points)
    .map((entry, i) => clampText(entry, PI_WORK_UI_LIMITS.label) ?? `#${i + 1}`);
  let seriesRaw: unknown[] = [];
  if (Array.isArray(obj.series)) seriesRaw = obj.series;
  else if (obj.series && typeof obj.series === "object") seriesRaw = [obj.series];
  else if (obj.values !== undefined) seriesRaw = [{ values: obj.values }];
  if (seriesRaw.length > PI_WORK_UI_LIMITS.series) {
    budget.truncations.push({ kind: "series", limit: PI_WORK_UI_LIMITS.series });
    seriesRaw = seriesRaw.slice(0, PI_WORK_UI_LIMITS.series);
  }
  const series = seriesRaw.map((entry) => {
    if (Array.isArray(entry)) return { name: null, values: truncateChartPoints(parseChartValues(entry), budget) };
    const s = objectEntries(entry);
    if (!s) return { name: null, values: [] as (number | null)[] };
    const name = clampText(s.name, PI_WORK_UI_LIMITS.label);
    const values = truncateChartPoints(parseChartValues(s.values ?? s.data), budget);
    return { name, values };
  });
  return {
    kind: "chart",
    chartKind,
    categories,
    series,
    unit: clampText(obj.unit, 12),
    caption: clampText(obj.caption, PI_WORK_UI_LIMITS.label),
  };
}

function truncateChartPoints(values: (number | null)[], budget: ParseBudget): (number | null)[] {
  if (values.length <= PI_WORK_UI_LIMITS.points) return values;
  budget.truncations.push({ kind: "points", limit: PI_WORK_UI_LIMITS.points });
  return values.slice(0, PI_WORK_UI_LIMITS.points);
}

function parseCompare(obj: Record<string, unknown>, path: string, budget: ParseBudget): PiWorkUiCompareNode {
  const list = Array.isArray(obj.items) ? obj.items : [];
  if (list.length < 2) throw { reason: "schema", path: `${path}.items` };
  const items = truncate(list, PI_WORK_UI_LIMITS.compareItems, budget, "items").map((entry, i) => {
    const item = objectEntries(entry);
    if (!item) throw { reason: "schema", path: `${path}.items[${i}]` };
    const title = clampText(item.title, PI_WORK_UI_LIMITS.label);
    if (title === null) throw { reason: "schema", path: `${path}.items[${i}].title` };
    let rowsRaw: unknown[];
    if (Array.isArray(item.rows)) rowsRaw = item.rows;
    else if (item.rows && typeof item.rows === "object" && !Array.isArray(item.rows)) {
      rowsRaw = Object.entries(item.rows as Record<string, unknown>).map(([label, value]) => [label, value]);
    } else rowsRaw = [];
    const rows = truncate(rowsRaw, PI_WORK_UI_LIMITS.compareRows, budget, "rows").map((row, j): [string, string] => {
      if (Array.isArray(row) && row.length >= 2) {
        const label = formatScalar(row[0]);
        const value = formatScalar(row[1]);
        if (label !== null && value !== null) return [label, value];
      }
      const entryObj = objectEntries(row);
      if (entryObj) {
        const label = clampText(entryObj.label ?? entryObj.name, PI_WORK_UI_LIMITS.label);
        const value = formatScalar(entryObj.value);
        if (label !== null && value !== null) return [label, value];
      }
      throw { reason: "schema", path: `${path}.items[${i}].rows[${j}]` };
    });
    return { title, badge: clampText(item.badge, 12), rows };
  });
  return { kind: "compare", items };
}

function parseSteps(obj: Record<string, unknown>, path: string, budget: ParseBudget): PiWorkUiStepsNode {
  const list = Array.isArray(obj.items) ? obj.items : [];
  if (list.length === 0) throw { reason: "schema", path: `${path}.items` };
  const items = truncate(list, PI_WORK_UI_LIMITS.steps, budget, "steps").map((entry, i) => {
    if (typeof entry === "string") return { label: entry, status: "todo" as PiWorkUiStepStatus, detail: null };
    const item = objectEntries(entry);
    if (!item) throw { reason: "schema", path: `${path}.items[${i}]` };
    const label = clampText(item.label ?? item.title, PI_WORK_UI_LIMITS.label);
    if (label === null) throw { reason: "schema", path: `${path}.items[${i}].label` };
    const status = typeof item.status === "string" ? STEP_STATUS_ALIASES[item.status] ?? "todo" : "todo";
    return { label, status, detail: clampText(item.detail, PI_WORK_UI_LIMITS.label) };
  });
  return { kind: "steps", items };
}

function parseCallout(obj: Record<string, unknown>, path: string): PiWorkUiCalloutNode {
  const text = clampText(obj.text, PI_WORK_UI_LIMITS.text);
  if (text === null) throw { reason: "schema", path: `${path}.text` };
  const tone = typeof obj.tone === "string" ? TONE_ALIASES[obj.tone] ?? "info" : "info";
  return { kind: "callout", text, tone: tone === "muted" ? "info" : tone };
}

function parseOptions(obj: Record<string, unknown>, path: string, budget: ParseBudget): PiWorkUiOptionsNode {
  const list = Array.isArray(obj.options) ? obj.options : [];
  if (list.length === 0) throw { reason: "schema", path: `${path}.options` };
  const options = truncate(list, PI_WORK_UI_LIMITS.options, budget, "options").map((entry, i) => {
    if (typeof entry === "string") return { label: entry, description: null };
    const item = objectEntries(entry);
    if (!item) throw { reason: "schema", path: `${path}.options[${i}]` };
    const label = clampText(item.label, PI_WORK_UI_LIMITS.label);
    if (label === null) throw { reason: "schema", path: `${path}.options[${i}].label` };
    return { label, description: clampText(item.description, PI_WORK_UI_LIMITS.label) };
  });
  const seen = new Set<string>();
  const deduped = options.filter((option) => {
    if (seen.has(option.label)) return false;
    seen.add(option.label);
    return true;
  });
  const freetextRaw = obj.freetext;
  const freetext =
    freetextRaw === true ? true : typeof freetextRaw === "string" && freetextRaw.trim() ? freetextRaw.trim() : null;
  return {
    kind: "options",
    id: clampText(obj.id, PI_WORK_UI_LIMITS.label) ?? "options",
    options: deduped,
    multi: obj.multi === true,
    freetext,
  };
}

function parseConfirm(obj: Record<string, unknown>): PiWorkUiConfirmNode {
  return {
    kind: "confirm",
    id: clampText(obj.id, PI_WORK_UI_LIMITS.label) ?? "confirm",
    confirmLabel: clampText(obj.confirmLabel, 12),
    cancelLabel: clampText(obj.cancelLabel, 12),
  };
}

export function parsePiWorkUi(source: string): PiWorkUiParseResult {
  const trimmed = source.trim();
  if (!trimmed) return { ok: false, error: { reason: "empty" } };
  if (new TextEncoder().encode(source).length > PI_WORK_UI_LIMITS.hardBytes) {
    return { ok: false, error: { reason: "tooLarge" } };
  }
  const parsed = relaxedJsonParse(trimmed);
  if (parsed === undefined) return { ok: false, error: { reason: "invalidJson" } };
  const budget = new ParseBudget();
  try {
    let root: PiWorkUiNode;
    if (Array.isArray(parsed)) {
      const list = truncate(parsed, PI_WORK_UI_LIMITS.children, budget, "children");
      root = { kind: "stack", title: null, children: list.map((child, i) => parseNode(child, 1, `children[${i}]`, budget)) };
    } else {
      root = parseNode(parsed, 1, "root", budget);
    }
    return { ok: true, root, truncations: budget.truncations };
  } catch (error) {
    return { ok: false, error: error as PiWorkUiError };
  }
}

export interface PiWorkUiReplyChoiceInput {
  title?: string | null;
  labels: string[];
  freetext?: string | null;
  choiceLabel?: string;
  otherLabel?: string;
}

export function piWorkUiReplyChoice(input: PiWorkUiReplyChoiceInput): string {
  const choiceLabel = input.choiceLabel ?? "Choice";
  const otherLabel = input.otherLabel ?? "Other";
  const lines = [PI_WORK_UI_REPLY_MARKER];
  if (input.title) lines.push(input.title);
  const labels = input.labels.filter((label) => label.trim());
  if (labels.length > 0) lines.push(`${choiceLabel}: ${labels.join(", ")}`);
  if (input.freetext?.trim()) lines.push(`${otherLabel}: ${input.freetext.trim()}`);
  return lines.join("\n");
}

export interface PiWorkUiReplyConfirmInput {
  title?: string | null;
  confirmed: boolean;
  label?: string | null;
  defaultLabel: string;
  confirmWord?: string;
  cancelWord?: string;
}

export function piWorkUiReplyConfirm(input: PiWorkUiReplyConfirmInput): string {
  const confirmWord = input.confirmWord ?? "Confirm";
  const cancelWord = input.cancelWord ?? "Cancel";
  const lines = [PI_WORK_UI_REPLY_MARKER];
  if (input.title) lines.push(input.title);
  const word = input.confirmed ? confirmWord : cancelWord;
  if (input.label && input.label !== input.defaultLabel && input.label !== word) {
    lines.push(`${word}: ${input.label}`);
  } else {
    lines.push(word);
  }
  return lines.join("\n");
}

export const PI_WORK_UI_SYSTEM_PROMPT_BLOCK = `## Visual replies (pi-work-ui)

- When real data fits a chart or cards, use a pi-work-ui fenced code block containing a single JSON object; plain conversation stays plain text.
- Supported types and fields: stack/row {children: [...], title?}; text {text, tone?: "muted"}; metric {label, value, tone?: "good"|"warn"|"bad", caption?}; chart {kind?: "bar"|"hbar"|"line"|"donut", categories: [...], series: [{name?, values: [...]}], unit?, caption?}; compare {items: [{title, badge?, rows: [[label, value], ...]}]} (2-4 items); steps {items: [{label, status?: "done"|"current"|"todo"|"failed", detail?}]}; callout {text, tone?: "info"|"good"|"warn"|"bad"}; options {id, options: [{label, description?}], multi?, freetext?}; confirm {id, confirmLabel?, cancelLabel?}.
- Never write a pi-work-ui payload inside a plain \`\`\`json block: always use the \`pi-work-ui\` fence, or it renders as raw JSON instead of cards.
- Children, series, points and options are limited (16 children, 6 series, 60 points, 8 options); oversized blocks are rejected.
- Never collect passwords, keys or verification codes inside cards; put options/confirm at the end of the reply and wait for the user's feedback before continuing.
- When the user taps an option or button, a new user message starts with ${PI_WORK_UI_REPLY_MARKER} and names the choice, e.g. "Choice: Plan A", "Other: ...", "Confirm: Start deploy", "Cancel".`;
