import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { IGNORED_NAMES, IGNORED_SUFFIXES, handleFilesGet } from "@/lib/server/files/handler";

const READ_TYPES = new Set(["read", "watch"]);
const WINDOWS_ABSOLUTE_RE = /^[a-zA-Z]:/;

export type H5PathResolution = { ok: true; absolutePath: string } | { ok: false; status: 403 | 404 };

export interface H5FileEntry {
  name: string;
  isDir: boolean;
  size: number;
  modified: string;
}

export interface H5FilesListing {
  path: string;
  entries: H5FileEntry[];
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function realCwd(cwd: string): string | null {
  try {
    return fs.realpathSync(cwd);
  } catch {
    return null;
  }
}

export function resolveH5Path(cwd: string, requested: string | null): H5PathResolution {
  const raw = (requested ?? "").replace(/\\/g, "/");
  if (raw.startsWith("/") || WINDOWS_ABSOLUTE_RE.test(raw) || raw.startsWith("//")) {
    return { ok: false, status: 403 };
  }
  const root = realCwd(cwd);
  if (root === null) return { ok: false, status: 404 };

  const target = path.resolve(root, raw);
  if (!isInside(root, target)) return { ok: false, status: 403 };

  let resolved: string;
  try {
    resolved = fs.realpathSync(target);
  } catch {
    return { ok: false, status: 404 };
  }
  if (!isInside(root, resolved)) return { ok: false, status: 403 };
  return { ok: true, absolutePath: resolved };
}

function reject(status: 403 | 404): NextResponse {
  return NextResponse.json({ error: status === 403 ? "forbidden" : "not_found" }, { status });
}

function listEntries(dir: string): H5FileEntry[] {
  const names = fs.readdirSync(dir);
  return names
    .filter((name) => !IGNORED_NAMES.has(name) && !IGNORED_SUFFIXES.some((suffix) => name.endsWith(suffix)))
    .map((name) => {
      try {
        const stat = fs.statSync(path.join(dir, name));
        return {
          name,
          isDir: stat.isDirectory(),
          size: stat.isFile() ? stat.size : 0,
          modified: stat.mtime.toISOString(),
        };
      } catch {
        return null;
      }
    })
    .filter((entry): entry is H5FileEntry => entry !== null)
    .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
}

export async function handleH5FilesList(req: Request, slug: string): Promise<Response> {
  const channel = resolveH5ChannelBySlug(slug);
  if (!channel) return reject(404);

  const requested = new URL(req.url).searchParams.get("path");
  const resolution = resolveH5Path(channel.cwd, requested);
  if (!resolution.ok) return reject(resolution.status);

  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolution.absolutePath);
  } catch {
    return reject(404);
  }
  if (!stat.isDirectory()) return NextResponse.json({ error: "not_a_directory" }, { status: 400 });

  const listing: H5FilesListing = {
    path: (requested ?? "")
      .replace(/\\/g, "/")
      .replace(/^\.\/+/, "")
      .replace(/\/+$/, ""),
    entries: listEntries(resolution.absolutePath),
  };
  return NextResponse.json(listing);
}

function segmentsOf(absolutePath: string): string[] {
  return absolutePath.split(path.sep).filter((segment) => segment.length > 0);
}

export async function handleH5FileRead(req: Request, slug: string): Promise<Response> {
  const channel = resolveH5ChannelBySlug(slug);
  if (!channel) return reject(404);

  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "read";
  if (!READ_TYPES.has(type)) return NextResponse.json({ error: "unsupported_type" }, { status: 400 });

  const resolution = resolveH5Path(channel.cwd, url.searchParams.get("path"));
  if (!resolution.ok) return reject(resolution.status);

  const inner = new URL("http://localhost/api/files");
  inner.searchParams.set("type", type);
  return await handleFilesGet(new NextRequest(inner, { headers: req.headers }), segmentsOf(resolution.absolutePath));
}
