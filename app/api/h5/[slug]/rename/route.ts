import { NextResponse } from "next/server";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { listH5Sessions } from "@/lib/server/open-management/h5-session-list";
import { renameSession } from "@/lib/server/sessions";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const payload =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const sessionId = typeof payload.sessionId === "string" ? payload.sessionId.trim() : "";
  if (!sessionId) return NextResponse.json({ error: "session is required" }, { status: 400 });
  const name = payload.name;
  if (typeof name !== "string") {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  const target = (await listH5Sessions(resolved.cwd)).find((row) => row.id === sessionId);
  if (!target) return NextResponse.json({ error: "session_not_found" }, { status: 404 });

  const renamed = await renameSession(sessionId, name);
  if (!renamed) return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
