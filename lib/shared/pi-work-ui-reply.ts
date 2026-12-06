import { PI_WORK_UI_REPLY_MARKER } from "./pi-work-ui";

const VALUE_SEPARATOR = ", ";
const WHITESPACE = /\s+/g;

export interface PiWorkUiReplyInput {
  actionLabel?: string | null;
  formState?: Record<string, unknown> | null;
}

interface PiWorkUiReplyField {
  name: string;
  text: string;
}

export function composePiWorkUiReply(input: PiWorkUiReplyInput): string {
  const lines = [PI_WORK_UI_REPLY_MARKER];
  for (const field of collectFields(input.formState)) lines.push(`${field.name}: ${field.text}`);
  const label = oneLine(input.actionLabel);
  if (label) lines.push(label);
  return lines.join("\n");
}

function collectFields(state: Record<string, unknown> | null | undefined): PiWorkUiReplyField[] {
  const fields = new Map<string, string>();
  visitFields(state, fields);
  return [...fields.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([name, text]) => ({ name, text }));
}

function visitFields(state: Record<string, unknown> | null | undefined, fields: Map<string, string>): void {
  if (!state || typeof state !== "object" || Array.isArray(state)) return;
  for (const [name, raw] of Object.entries(state)) {
    if (name.startsWith("$")) continue;
    if (isFormGroup(raw)) {
      visitFields(raw as Record<string, unknown>, fields);
      continue;
    }
    const text = formatValue(unwrapField(raw));
    if (!text || fields.has(name)) continue;
    fields.set(name, text);
  }
}

function isFormGroup(value: unknown): boolean {
  return isPlainObject(value) && !isFieldRecord(value);
}

function isFieldRecord(value: unknown): value is { value: unknown } {
  if (!isPlainObject(value) || !("value" in value)) return false;
  return Object.keys(value).every((key) => key === "value" || key === "componentType");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function unwrapField(value: unknown): unknown {
  return isFieldRecord(value) ? value.value : value;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return oneLine(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return formatList(value.map(formatValue));
  if (isPlainObject(value)) return formatRecord(value);
  return "";
}

function formatList(parts: string[]): string {
  return parts.filter(Boolean).join(VALUE_SEPARATOR);
}

function formatRecord(value: Record<string, unknown>): string {
  const entries = Object.entries(value);
  if (entries.every(([, item]) => typeof item === "boolean")) {
    return formatList(entries.filter(([, item]) => item === true).map(([key]) => key));
  }
  return formatList(entries.map(([key, item]) => `${key}=${formatValue(item)}`));
}

function oneLine(value: string | null | undefined): string {
  return (value ?? "").replace(WHITESPACE, " ").trim();
}
