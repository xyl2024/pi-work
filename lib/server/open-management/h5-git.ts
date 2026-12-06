import { NextResponse } from "next/server";
import path from "node:path";
import { getFileDiff, getRepoStatus } from "@/lib/server/git-diff";
import { readHeadText } from "@/lib/server/git-head-content";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";

const WINDOWS_ABSOLUTE_RE = /^[a-zA-Z]:/;

function forbidden(): NextResponse {
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

export function h5RepoRelativePath(file: string | null): string | null {
  if (!file) return null;
  const normalized = file.replace(/\\/g, "/");
  if (normalized.startsWith("/") || WINDOWS_ABSOLUTE_RE.test(normalized)) return null;
  const cleaned = path.posix.normalize(normalized);
  if (cleaned === ".." || cleaned.startsWith("../")) return null;
  return cleaned.replace(/^\.\/+/, "");
}

export async function handleH5GitStatus(req: Request, slug: string): Promise<Response> {
  const channel = resolveH5ChannelBySlug(slug);
  if (!channel) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const force = new URL(req.url).searchParams.get("force") === "1";
  return NextResponse.json(await getRepoStatus(channel.cwd, { force }));
}

export async function handleH5GitDiff(req: Request, slug: string): Promise<Response> {
  const channel = resolveH5ChannelBySlug(slug);
  if (!channel) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const params = new URL(req.url).searchParams;
  const file = h5RepoRelativePath(params.get("file"));
  if (file === null) return forbidden();

  const diff = await getFileDiff(channel.cwd, file, params.get("staged") === "1");
  return NextResponse.json(diff);
}

export async function handleH5GitContent(req: Request, slug: string): Promise<Response> {
  const channel = resolveH5ChannelBySlug(slug);
  if (!channel) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const file = h5RepoRelativePath(new URL(req.url).searchParams.get("file"));
  if (file === null) return forbidden();

  const content = await readHeadText(channel.cwd, file).catch(() => null);
  return NextResponse.json({ content });
}
