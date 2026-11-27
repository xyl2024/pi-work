import { NextResponse } from "next/server";
import { readSessionDetails } from "@/lib/server/sessions";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5SessionMapping } from "@/lib/server/open-management/h5-sessions";

type RouteContext = { params: Promise<{ slug: string }> };

const EMPTY = { messages: [], entryIds: [], sessionId: null };

export async function GET(req: Request, { params }: RouteContext) {
  const { slug } = await params;
  if (!resolveH5ChannelBySlug(slug)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const instanceId = new URL(req.url).searchParams.get("instance");
  if (!instanceId) return NextResponse.json(EMPTY);

  const mapping = readH5SessionMapping(slug, instanceId);
  if (!mapping) return NextResponse.json(EMPTY);

  const details = await readSessionDetails(mapping.sessionId);
  if (!details) return NextResponse.json({ ...EMPTY, sessionId: mapping.sessionId });

  return NextResponse.json({
    messages: details.context.messages,
    entryIds: details.context.entryIds,
    sessionId: mapping.sessionId,
  });
}
