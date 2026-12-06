import path from "path";
import { getRepoRoot, runGit } from "@/lib/server/git-diff";

export const MAX_HEAD_CONTENT_CHARS = 500_000;

function repoRelativePath(repoRoot: string, filePath: string): string | null {
  const relative = path.relative(repoRoot, path.resolve(repoRoot, filePath));
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join("/");
}

export async function readHeadText(cwd: string, filePath: string): Promise<string | null> {
  const repoRoot = await getRepoRoot(cwd);
  if (!repoRoot) return null;

  const relative = repoRelativePath(repoRoot, filePath);
  if (!relative) return null;

  const res = await runGit(repoRoot, ["show", `HEAD:${relative}`]);
  if (!res) {
    const existsInHead = await runGit(repoRoot, ["cat-file", "-e", `HEAD:${relative}`]);
    return existsInHead ? null : "";
  }

  const content = res.stdout;
  if (content.length > MAX_HEAD_CONTENT_CHARS) return null;
  if (content.includes("\0")) return null;
  return content;
}
