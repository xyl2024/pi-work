export const PI_WORK_UI_REPLY_MARKER = "[pi-work-ui reply]";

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
