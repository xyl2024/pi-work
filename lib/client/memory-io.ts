"use client";

import type { MemoryNoteDraft } from "@/lib/shared/memory-note";
import type {
  MemoryNoteDetailResponse,
  MemoryNotesResponse,
} from "@/lib/shared/memory-view";
import type {
  MemoryDreamRunResponse,
  MemoryDreamsResponse,
  MemoryDreamStartResponse,
} from "@/lib/shared/memory-dream";

export class MemoryDisabledError extends Error {
  constructor() {
    super("Memory is not enabled");
    this.name = "MemoryDisabledError";
  }
}

export class MemoryConflictError extends Error {
  readonly content: string;
  readonly mtime: string;

  constructor(content: string, mtime: string) {
    super("Memory note changed on disk");
    this.name = "MemoryConflictError";
    this.content = content;
    this.mtime = mtime;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (res.status === 404) throw new MemoryDisabledError();
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function fetchMemoryNotes(
  cwd: string | null,
  signal?: AbortSignal,
): Promise<MemoryNotesResponse> {
  const query = cwd === null ? "" : `?cwd=${encodeURIComponent(cwd)}`;
  return request<MemoryNotesResponse>(`/api/memory/notes${query}`, { signal });
}

export async function fetchMemoryNote(
  file: string,
  options: { archived?: boolean } = {},
): Promise<MemoryNoteDetailResponse> {
  const query = `file=${encodeURIComponent(file)}${options.archived === true ? "&archive=1" : ""}`;
  return request<MemoryNoteDetailResponse>(`/api/memory/note?${query}`);
}

export async function saveMemoryNote(
  file: string,
  draft: MemoryNoteDraft,
  options: { openedMtime?: string | null; force?: boolean } = {},
): Promise<{ mtime: string }> {
  const res = await fetch("/api/memory/note", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file,
      draft,
      ...(options.openedMtime != null ? { mtime: options.openedMtime } : {}),
      ...(options.force === true ? { force: true } : {}),
    }),
  });
  if (res.status === 409) {
    const body = (await res.json().catch(() => ({}))) as { content?: string; mtime?: string };
    if (typeof body.content === "string" && typeof body.mtime === "string") {
      throw new MemoryConflictError(body.content, body.mtime);
    }
  }
  if (res.status === 404) throw new MemoryDisabledError();
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as { mtime: string };
}

export async function createMemoryNote(
  file: string,
  draft: MemoryNoteDraft,
): Promise<{ created: true; mtime: string }> {
  return request<{ created: true; mtime: string }>("/api/memory/note", {
    method: "POST",
    body: JSON.stringify({ file, draft }),
  });
}

export async function deleteMemoryNote(file: string): Promise<{ deleted: true }> {
  return request<{ deleted: true }>(`/api/memory/note?file=${encodeURIComponent(file)}`, {
    method: "DELETE",
  });
}

export class MemoryDreamBusyError extends Error {
  readonly runningSince: number | null;

  constructor(runningSince: number | null) {
    super("A memory dream is already running");
    this.name = "MemoryDreamBusyError";
    this.runningSince = runningSince;
  }
}

export async function fetchMemoryDreams(signal?: AbortSignal): Promise<MemoryDreamsResponse> {
  return request<MemoryDreamsResponse>("/api/memory/dreams", { signal });
}

export async function startMemoryDream(): Promise<MemoryDreamStartResponse> {
  const res = await fetch("/api/memory/dreams/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
  });
  const body = (await res.json().catch(() => ({}))) as Partial<MemoryDreamStartResponse> & { error?: string };
  if (res.status === 409) throw new MemoryDreamBusyError(body.runningSince ?? null);
  if (res.status === 404) throw new MemoryDisabledError();
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return { started: body.started === true, runId: body.runId ?? null, runningSince: body.runningSince ?? null };
}

export async function fetchMemoryDreamRun(runId: string): Promise<MemoryDreamRunResponse> {
  return request<MemoryDreamRunResponse>(`/api/memory/dreams/${encodeURIComponent(runId)}`);
}
