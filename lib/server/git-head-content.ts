import { execFile } from "node:child_process";
import path from "node:path";
import { readConfig } from "@/lib/server/config";
import { GIT_MAX_BUFFER_BYTES, GIT_TIMEOUT_MS, getRepoRoot } from "@/lib/server/git-diff";

interface GitCapture {
  exitCode: number | null;
  stdout: string;
}

function runGitCapture(cwd: string, args: string[]): Promise<GitCapture> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER_BYTES,
        windowsHide: true,
        encoding: "utf8",
      },
      (error, stdout) => {
        if (!error) {
          resolve({ exitCode: 0, stdout });
          return;
        }
        const code = (error as { code?: number | string }).code;
        resolve({ exitCode: typeof code === "number" ? code : null, stdout: "" });
      },
    );
  });
}

function baselineCharLimit(): number {
  return readConfig().file_viewer.max_size_mb.text * 1024 * 1024;
}

function repoRelativePath(cwd: string, repoRoot: string, filePath: string): string | null {
  const relative = path.relative(repoRoot, path.resolve(cwd, filePath));
  if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`)) return null;
  if (path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join("/");
}

export async function readHeadText(cwd: string, filePath: string): Promise<string | null> {
  const repoRoot = await getRepoRoot(cwd);
  if (!repoRoot) return null;

  const relative = repoRelativePath(cwd, repoRoot, filePath);
  if (!relative) return null;

  const shown = await runGitCapture(repoRoot, ["show", `HEAD:${relative}`]);
  if (shown.exitCode !== 0) {
    const probe = await runGitCapture(repoRoot, [
      "rev-parse",
      "--verify",
      "--quiet",
      `HEAD:${relative}`,
    ]);
    return probe.exitCode === 1 ? "" : null;
  }

  const content = shown.stdout;
  if (content.length > baselineCharLimit()) return null;
  if (content.includes("\0")) return null;
  return content;
}
