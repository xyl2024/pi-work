import { encodeFilePathForApi, getFileName, normalizeFilePathSlashes } from "./file-paths";

const WINDOWS_ABSOLUTE_RE = /^[a-zA-Z]:[\\/]/;
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export interface FileLinkTarget {
  path: string;
  name: string;
  line?: number;
}

const LINE_SUFFIX_RE = /:(\d+)$/;

function splitLineSuffix(path: string): { path: string; line?: number } {
  const match = path.match(LINE_SUFFIX_RE);
  if (!match) return { path };
  const line = Number(match[1]);
  if (!Number.isFinite(line) || line < 1) return { path };
  return { path: path.slice(0, match.index), line };
}

function normalizeJoinedPath(path: string): string {
  const normalized = normalizeFilePathSlashes(path);
  const isAbsolute = normalized.startsWith("/");
  const out: string[] = [];
  for (const segment of normalized.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else if (!isAbsolute) out.push("..");
      continue;
    }
    out.push(segment);
  }
  const joined = out.join("/");
  return isAbsolute ? `/${joined}` : joined;
}

function decodePath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function resolveFileLink(href: string | null | undefined, cwd?: string | null): FileLinkTarget | null {
  const raw = href?.trim();
  if (!raw) return null;
  if (raw.startsWith("#") || raw.startsWith("?") || raw.startsWith("//")) return null;

  const withoutFragment = raw.split("#", 1)[0];
  if (!withoutFragment) return null;

  const decoded = splitLineSuffix(decodePath(withoutFragment));
  const isWindowsAbsolute = WINDOWS_ABSOLUTE_RE.test(decoded.path);
  if (!isWindowsAbsolute && SCHEME_RE.test(decoded.path)) return null;

  let path: string;
  if (isWindowsAbsolute || decoded.path.startsWith("/")) {
    path = normalizeJoinedPath(decoded.path);
  } else {
    if (!cwd) return null;
    path = normalizeJoinedPath(`${normalizeFilePathSlashes(cwd).replace(/\/+$/, "")}/${decoded.path}`);
  }
  if (!path) return null;

  return { path, name: getFileName(path), line: decoded.line };
}

const FILE_URL_RE = /^file:\/\//i;

function pathFromFileUrl(raw: string): string {
  const rest = raw.replace(FILE_URL_RE, "").replace(/^localhost(?=[\\/])/i, "");
  return rest.replace(/^\/([a-zA-Z]:[\\/])/, "$1");
}

export function resolveImageSrc(src: string | null | undefined, baseDir?: string | null): string {
  const raw = pathFromFileUrl(src?.trim() ?? "");
  if (!raw) return "";
  if (raw.startsWith("/api/files/")) return raw;
  const isWindowsAbsolute = WINDOWS_ABSOLUTE_RE.test(raw);
  if (!isWindowsAbsolute && (SCHEME_RE.test(raw) || raw.startsWith("//"))) return raw;
  const target = resolveFileLink(raw, baseDir);
  if (!target) return raw;
  return `/api/files/${encodeFilePathForApi(target.path)}?type=read`;
}
