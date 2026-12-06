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
