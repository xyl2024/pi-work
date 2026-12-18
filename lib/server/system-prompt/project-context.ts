import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, posix, resolve as resolveNodePath, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import type { SystemPromptContextFile } from "./renderer";

const CONTEXT_FILE_CANDIDATES = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

function platformPath() {
  return process.platform === "win32" ? win32 : posix;
}

function normalizeWindowsShellPath(filePath: string): string {
  if (!filePath.startsWith("/") || filePath.startsWith("//") || filePath.includes("\\")) return filePath;
  const match = filePath.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
  if (!match) return filePath;
  const suffix = match[2]?.replaceAll("/", "\\");
  return `${match[1].toUpperCase()}:\\${suffix ?? ""}`;
}

function normalizePath(input: string): string {
  let normalized = input.replace(UNICODE_SPACES, " ");
  if (process.platform === "win32") normalized = normalizeWindowsShellPath(normalized);
  const home = homedir();
  if (normalized === "~") return home;
  if (normalized.startsWith("~/") || (process.platform === "win32" && normalized.startsWith("~\\"))) {
    return join(home, normalized.slice(2));
  }
  if (/^file:\/\//.test(normalized)) return fileURLToPath(normalized);
  return normalized;
}

export function resolveProjectPath(input: string, baseDir = process.cwd()): string {
  const normalized = normalizePath(input);
  const normalizedBase = normalizePath(baseDir);
  return isAbsolute(normalized) ? resolveNodePath(normalized) : resolveNodePath(normalizedBase, normalized);
}

export function canonicalizePath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function pathComparisonKey(path: string): string {
  const api = platformPath();
  const resolved = api.resolve(path);
  return api === win32 ? resolved.toLowerCase() : resolved;
}

function pathsEqual(left: string, right: string): boolean {
  return pathComparisonKey(left) === pathComparisonKey(right);
}

function isPathWithin(parent: string, child: string): boolean {
  const parentKey = pathComparisonKey(parent);
  const childKey = pathComparisonKey(child);
  if (childKey === parentKey) return true;
  const pathSep = platformPath().sep;
  return childKey.startsWith(parentKey.endsWith(pathSep) ? parentKey : `${parentKey}${pathSep}`);
}

function stripBom(content: string): string {
  return content.startsWith("\uFEFF") ? content.slice(1) : content;
}

export interface GitPaths {
  repoDir: string;
  commonGitDir: string;
  headPath: string;
}

export function findGitPaths(cwd: string): GitPaths | null {
  let dir = cwd;
  for (;;) {
    const gitPath = join(dir, ".git");
    if (existsSync(gitPath)) {
      try {
        const stat = statSync(gitPath);
        if (stat.isFile()) {
          const content = readFileSync(gitPath, "utf8").trim();
          if (content.startsWith("gitdir: ")) {
            const gitDir = resolveNodePath(dir, content.slice(8).trim());
            const headPath = join(gitDir, "HEAD");
            if (!existsSync(headPath)) return null;
            const commonDirPath = join(gitDir, "commondir");
            const commonGitDir = existsSync(commonDirPath)
              ? resolveNodePath(gitDir, readFileSync(commonDirPath, "utf8").trim())
              : gitDir;
            return { repoDir: dir, commonGitDir, headPath };
          }
        } else if (stat.isDirectory()) {
          const headPath = join(gitPath, "HEAD");
          if (!existsSync(headPath)) return null;
          return { repoDir: dir, commonGitDir: gitPath, headPath };
        }
      } catch {
        return null;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function loadContextFileFromDir(dir: string): SystemPromptContextFile | null {
  for (const filename of CONTEXT_FILE_CANDIDATES) {
    const filePath = join(dir, filename);
    if (!existsSync(filePath)) continue;
    try {
      if (!statSync(filePath).isFile()) continue;
      return { path: filePath, content: stripBom(readFileSync(filePath, "utf-8")) };
    } catch {
      continue;
    }
  }
  return null;
}

export function findShadowedContextFile(cwd: string): string | undefined {
  const gitPaths = findGitPaths(cwd);
  if (!gitPaths) return undefined;
  const commonGitDir = canonicalizePath(gitPaths.commonGitDir);
  const worktreeRoot = canonicalizePath(gitPaths.repoDir);
  const mainRepoRoot = dirname(commonGitDir);
  if (!isPathWithin(mainRepoRoot, worktreeRoot) || pathsEqual(worktreeRoot, mainRepoRoot)) return undefined;
  if (!pathsEqual(canonicalizePath(join(mainRepoRoot, ".git")), commonGitDir)) return undefined;
  const worktreeContextFile = loadContextFileFromDir(worktreeRoot);
  return worktreeContextFile ? join(mainRepoRoot, basename(worktreeContextFile.path)) : undefined;
}

export function loadProjectContextFiles(options: { cwd: string; agentDir: string }): SystemPromptContextFile[] {
  const resolvedCwd = resolveProjectPath(options.cwd);
  const resolvedAgentDir = resolveProjectPath(options.agentDir);
  const contextFiles: SystemPromptContextFile[] = [];
  const seenPaths = new Set<string>();
  const globalContext = loadContextFileFromDir(resolvedAgentDir);
  if (globalContext) {
    contextFiles.push(globalContext);
    seenPaths.add(globalContext.path);
  }
  const ancestorContextFiles: SystemPromptContextFile[] = [];
  const shadowedContextFile = findShadowedContextFile(resolvedCwd);
  let currentDir = resolvedCwd;
  for (;;) {
    const contextFile = loadContextFileFromDir(currentDir);
    const isShadowed =
      shadowedContextFile !== undefined &&
      contextFile !== null &&
      pathsEqual(join(canonicalizePath(currentDir), basename(contextFile.path)), shadowedContextFile);
    if (contextFile && !isShadowed && !seenPaths.has(contextFile.path)) {
      ancestorContextFiles.unshift(contextFile);
      seenPaths.add(contextFile.path);
    }
    const parentDir = dirname(currentDir);
    if (parentDir === currentDir) break;
    currentDir = parentDir;
  }
  contextFiles.push(...ancestorContextFiles);
  return contextFiles;
}

export const PROJECT_CONTEXT_FILE_CANDIDATES: readonly string[] = CONTEXT_FILE_CANDIDATES;
