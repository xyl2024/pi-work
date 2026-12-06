"use client";

import {
  fetchHeadText,
  json,
  type FileAccess,
  type FileDiffPayload,
  type FileEntrySummary,
  type FileTextContent,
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

  return {
    readOnly: true,

    async listDir(dirPath) {
      const res = await fetch(`${base}/files?path=${encodeURIComponent(toRelative(dirPath))}`, {
        cache: "no-store",
      });
      if (!res.ok) return [];
      const data = await json<{ entries?: FileEntrySummary[] }>(res);
      return data.entries ?? [];
    },

    async statPath() {
      return null;
    },

    async readText(filePath) {
      const data = await json<FileTextContent & { error?: string }>(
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
      return await json<FileDiffPayload>(
        await fetch(
          `${base}/git/diff?file=${encodeURIComponent(repoPath)}&staged=${staged ? "1" : "0"}`,
        ),
      );
    },

    async readHeadText(_cwd, filePath) {
      return await fetchHeadText(
        `${base}/git/content?file=${encodeURIComponent(toRelative(filePath))}`,
        { cache: "no-store" },
      );
    },

    async loadGitStatus(): Promise<GitStatusResponse | null> {
      const res = await fetch(`${base}/git`, { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as GitStatusResponse;
    },
  };
}
