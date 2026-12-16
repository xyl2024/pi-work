export interface ModelTableModel {
  id: string;
  name?: string;
  reasoning?: boolean;
  input?: readonly string[];
  api?: string;
  contextWindow?: number;
  cost?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; tiers?: unknown[] };
}

export interface ModelTableItemModel extends ModelTableModel {
  provider: string;
}

export interface ModelTableRowItem {
  key: string;
  model: ModelTableModel;
}

export interface ModelTableRowView {
  title: string;
  subtitle: string | null;
  capabilities: string[];
  context: string;
  price: string;
}

export const UNKNOWN_MODEL_VALUE = "—";

export const MODEL_CAPABILITY_LABELS = {
  reasoning: "Reasoning",
  imageInput: "Image input",
} as const;

function decimal(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function formatContextWindow(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return UNKNOWN_MODEL_VALUE;
  if (value >= 1_048_576) return `${decimal(value / 1_048_576)}M`;
  if (value >= 1024) return `${decimal(value / 1024)}K`;
  return String(value);
}

export function formatModelPrice(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return UNKNOWN_MODEL_VALUE;
  return `$${String(Number(value.toFixed(4)))}`;
}

export function modelCapabilities(model: ModelTableModel): string[] {
  const capabilities: string[] = [];
  if (model.reasoning) capabilities.push(MODEL_CAPABILITY_LABELS.reasoning);
  if (model.input?.includes("image")) capabilities.push(MODEL_CAPABILITY_LABELS.imageInput);
  return capabilities;
}

export function runtimeModelTableItems(
  models: readonly ModelTableItemModel[],
  providerId: string,
): ModelTableRowItem[] {
  return models
    .filter((model) => model.provider === providerId)
    .map((model, index) => ({ key: `${providerId}:${index}:${model.id}`, model }));
}

function formatModelPricePair(input: number | null | undefined, output: number | null | undefined): string {
  const inputPrice = formatModelPrice(input);
  const outputPrice = formatModelPrice(output);
  if (inputPrice === UNKNOWN_MODEL_VALUE && outputPrice === UNKNOWN_MODEL_VALUE) return UNKNOWN_MODEL_VALUE;
  return `${inputPrice} / ${outputPrice}`;
}

export function modelTableRow(model: ModelTableModel): ModelTableRowView {
  const name = model.name?.trim() ?? "";
  const id = model.id.trim();
  const title = name || id;
  return {
    title,
    subtitle: name && id && name !== id ? id : null,
    capabilities: modelCapabilities(model),
    context: formatContextWindow(model.contextWindow),
    price: formatModelPricePair(model.cost?.input, model.cost?.output),
  };
}
