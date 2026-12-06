"use client";

import { encodeFilePathForApi } from "@/lib/shared/file-paths";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";

export interface FileEntrySummary {
  name: string;
  isDir: boolean;
  size: number;
  modified: string;
}

export interface FilePathStat {
  isDir: boolean;
}

export interface FileTextContent {
  content: string;
  size: number;
  language?: string;
}

export interface FileDiffPayload {
  diff: string | null;
  truncated: boolean;
}

export interface FileAccess {
  readOnly: boolean;
  listDir(dirPath: string): Promise<FileEntrySummary[]>;
  statPath(filePath: string): Promise<FilePathStat | null>;
  readText(filePath: string): Promise<FileTextContent>;
  writeText(filePath: string, content: string): Promise<void>;
  readUrl(filePath: string, version?: number): string;
  watchUrl(filePath: string): string | null;
  loadFileDiff(cwd: string, repoPath: string, staged: boolean): Promise<FileDiffPayload>;
  readHeadText(cwd: string | null, filePath: string): Promise<string | null>;
  loadGitStatus(cwd: string, force: boolean): Promise<GitStatusResponse | null>;
}

export async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchHeadText(
  url: string,
  init?: RequestInit,
): Promise<string | null> {
  const res = await fetch(url, init);
  if (!res.ok) return null;
  const data = (await res.json().catch(() => ({ content: null }))) as {
    content?: string | null;
  };
  return data.content ?? null;
}

export const DESKTOP_FILE_ACCESS: FileAccess = {
  readOnly: false,

  async listDir(dirPath) {
    const res = await fetch(`/api/files/${encodeFilePathForApi(dirPath)}?type=list`);
    if (!res.ok) return [];
    const data = await json<{ entries?: FileEntrySummary[] }>(res);
    return data.entries ?? [];
  },

  async statPath(filePath) {
    const res = await fetch(`/api/files/${encodeFilePathForApi(filePath)}?type=stat`);
    if (!res.ok) return null;
    const data = await json<{ isDir?: boolean }>(res);
    return data.isDir === undefined ? null : { isDir: data.isDir };
  },

  async readText(filePath) {
    const data = await json<FileTextContent & { error?: string }>(
      await fetch(`/api/files/${encodeFilePathForApi(filePath)}?type=read`),
    );
    if (data.error) throw new Error(data.error);
    return data;
  },

  async writeText(filePath, content) {
    const res = await fetch(`/api/files/${encodeFilePathForApi(filePath)}?type=write`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({ error: `HTTP ${res.status}` }))) as {
        error?: string;
      };
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
  },

  readUrl(filePath, version) {
    return `/api/files/${encodeFilePathForApi(filePath)}?type=read${version ? `&v=${version}` : ""}`;
  },

  watchUrl(filePath) {
    return `/api/files/${encodeFilePathForApi(filePath)}?type=watch`;
  },

  async loadFileDiff(cwd, repoPath, staged) {
    return await json<FileDiffPayload>(
      await fetch(
        `/api/git/diff?cwd=${encodeURIComponent(cwd)}&file=${encodeURIComponent(repoPath)}&staged=${staged ? "1" : "0"}`,
      ),
    );
  },

  async readHeadText(cwd, filePath) {
    if (cwd === null) return null;
    return await fetchHeadText(
      `/api/git/content?cwd=${encodeURIComponent(cwd)}&file=${encodeURIComponent(filePath)}`,
    );
  },

  async loadGitStatus(cwd, force) {
    return await json<GitStatusResponse>(
      await fetch(`/api/git?cwd=${encodeURIComponent(cwd)}${force ? "&force=1" : ""}`),
    );
  },
};
