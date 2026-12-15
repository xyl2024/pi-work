"use client";

import {
  isDiscoverProblemCode,
  type DiscoveredModel,
  type DiscoverModelsInput,
  type DiscoverProblem,
} from "@/lib/shared/models-discover";
import type { ApiKeyProvider, ModelsJson, OAuthProvider } from "@/lib/shared/models-config";

const savedListeners = new Set<() => void>();

export function subscribeModelsConfigSaved(listener: () => void): () => void {
  savedListeners.add(listener);
  return () => {
    savedListeners.delete(listener);
  };
}

export interface AgentDefaultModel {
  provider: string;
  modelId: string;
}

function notifyModelsConfigSaved(): void {
  for (const listener of savedListeners) listener();
}

export async function fetchModelsConfigPayload(): Promise<unknown> {
  const res = await fetch("/api/models-config");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

export async function putModelsConfig(config: ModelsJson): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("/api/models-config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  const body = (await res.json()) as { success?: boolean; error?: string };
  if (!res.ok || body.error) {
    return { ok: false, error: body.error ?? `HTTP ${res.status}` };
  }
  notifyModelsConfigSaved();
  return { ok: true };
}

export async function fetchAgentDefaultModel(): Promise<AgentDefaultModel | null> {
  const res = await fetch("/api/agent-settings/default-model");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { defaultModel?: AgentDefaultModel | null };
  return body.defaultModel ?? null;
}

export async function putAgentDefaultModel(next: AgentDefaultModel): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("/api/agent-settings/default-model", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(next),
  });
  const body = (await res.json()) as { success?: boolean; error?: string };
  if (!res.ok || body.error) {
    return { ok: false, error: body.error ?? `HTTP ${res.status}` };
  }
  return { ok: true };
}

export async function fetchOAuthProviders(): Promise<OAuthProvider[]> {
  const res = await fetch("/api/auth/providers");
  const body = (await res.json()) as { providers?: OAuthProvider[] };
  return body.providers ?? [];
}

export async function fetchApiKeyProviders(): Promise<ApiKeyProvider[]> {
  const res = await fetch("/api/auth/all-providers");
  const body = (await res.json()) as { providers?: ApiKeyProvider[] };
  return body.providers ?? [];
}

export type DiscoverModelsOutcome = { ok: true; models: DiscoveredModel[] } | { ok: false; problem: DiscoverProblem };

export async function discoverModels(input: DiscoverModelsInput): Promise<DiscoverModelsOutcome> {
  let res: Response;
  try {
    res = await fetch("/api/models-config/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch (error) {
    return {
      ok: false,
      problem: { code: "unreachable", params: { reason: error instanceof Error ? error.message : String(error) } },
    };
  }
  const body = (await res.json().catch(() => ({}))) as {
    models?: DiscoveredModel[];
    code?: unknown;
    params?: Record<string, string>;
  };
  if (!res.ok || !Array.isArray(body.models)) {
    if (isDiscoverProblemCode(body.code)) return { ok: false, problem: { code: body.code, params: body.params } };
    return { ok: false, problem: { code: "requestFailed", params: { status: String(res.status) } } };
  }
  return { ok: true, models: body.models };
}
