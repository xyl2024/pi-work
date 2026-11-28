import { getLocalStorage } from "./local-storage";
import type { ModelRef } from "@/lib/shared/h5-config";

const PREFIX = "pi-work:h5";

function storageKey(slug: string): string {
  return `${PREFIX}:${slug}:model`;
}

export function readH5ModelPreference(slug: string): ModelRef | null {
  const store = getLocalStorage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(storageKey(slug));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (typeof value.provider !== "string" || typeof value.modelId !== "string") return null;
    if (!value.provider || !value.modelId) return null;
    return { provider: value.provider, modelId: value.modelId };
  } catch {
    return null;
  }
}

export function writeH5ModelPreference(slug: string, model: ModelRef): void {
  const store = getLocalStorage();
  if (!store) return;
  try {
    store.setItem(storageKey(slug), JSON.stringify(model));
  } catch {
  }
}
