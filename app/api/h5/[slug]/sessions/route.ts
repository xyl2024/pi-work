import { NextResponse } from "next/server";
import { parseSessionSourceList } from "@/lib/shared/session-source-marker";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { listH5Sessions } from "@/lib/server/open-management/h5-session-list";
import { decodeSessionCursor, encodeSessionCursor } from "@/lib/server/session-cursor";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const url = new URL(req.url);
  const sources = parseSessionSourceList(url.searchParams.get("sources"));
  if (sources === undefined) {
    return NextResponse.json({ error: "invalid_sources" }, { status: 400 });
  }
  const rows = await listH5Sessions(resolved.cwd, sources);
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw ? Math.max(1, parseInt(limitRaw, 10) || 0) : 0;
  if (limit === 0) return NextResponse.json({ sessions: rows, nextCursor: null });

  const cursorRaw = url.searchParams.get("cursor");
  const cursor = cursorRaw ? decodeSessionCursor(cursorRaw) : null;
  const found = cursor ? rows.findIndex((row) => row.id === cursor.id) : -1;
  const startIdx = found + 1;
  const page = rows.slice(startIdx, startIdx + limit);
  const last = page[page.length - 1];
  const nextCursor =
    last && startIdx + limit < rows.length
      ? encodeSessionCursor({ modified: last.modified, id: last.id })
      : null;
  return NextResponse.json({ sessions: page, nextCursor });
}
