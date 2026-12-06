"use client";

import type {
  FileAccess,
  FileDiffPayload,
  FileEntrySummary,
  FileTextContent,
} from "@/lib/client/file-access";
import type { GitStatusResponse } from "@/lib/shared/git-diff-types";

function toRelative(filePath: string): string {
  return filePath.replace(/^\/+/, "");
}

export function createH5FileAccess(slug: string): FileAccess {
  const base = `/api/h5/${encodeURIComponent(slug)}`;
  const fileUrl = (filePath: string, type: string, version?: number): string => {
    const query = `path=${encodeURIComponent(toRelative(filePath))}&type=${type}`;
    return `${base}/file?${query}${version ? `&v=${version}` : ""}`;
  };

  async function readJson<T>(res: Response): Promise<T> {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  return {
    readOnly: true,

    async listDir(dirPath) {
      const res = await fetch(`${base}/files?path=${encodeURIComponent(toRelative(dirPath))}`, {
        cache: "no-store",
      });
      if (!res.ok) return [];
      const data = await readJson<{ entries?: FileEntrySummary[] }>(res);
      return data.entries ?? [];
    },

    async statPath() {
      return null;
    },

    async readText(filePath) {
      const data = await readJson<FileTextContent & { error?: string }>(
        await fetch(fileUrl(filePath, "read")),
      );
      if (data.error) throw new Error(data.error);
      return data;
    },

    async writeText() {
      throw new Error("read_only");
    },

    readUrl(filePath, version) {
      return fileUrl(filePath, "read", version);
    },

    watchUrl(filePath) {
      return fileUrl(filePath, "watch");
    },

    async loadFileDiff(_cwd, repoPath, staged): Promise<FileDiffPayload> {
      return await readJson<FileDiffPayload>(
        await fetch(
          `${base}/git/diff?file=${encodeURIComponent(repoPath)}&staged=${staged ? "1" : "0"}`,
        ),
      );
    },

    async readHeadText(_cwd, filePath) {
      const res = await fetch(
        `${base}/git/content?file=${encodeURIComponent(toRelative(filePath))}`,
        { cache: "no-store" },
      );
      if (!res.ok) return null;
      const data = (await res.json().catch(() => ({ content: null }))) as {
        content?: string | null;
      };
      return data.content ?? null;
    },

    async loadGitStatus(): Promise<GitStatusResponse | null> {
      const res = await fetch(`${base}/git`, { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as GitStatusResponse;
    },
  };
}
