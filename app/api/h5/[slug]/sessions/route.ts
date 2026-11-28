import { NextResponse } from "next/server";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { listH5Sessions } from "@/lib/server/open-management/h5-session-list";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ sessions: await listH5Sessions(resolved.cwd) });
}
