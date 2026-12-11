import { NextResponse } from "next/server";
import { cwdTopic, parseStatusTopics } from "@/lib/shared/status-stream";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { statusEventResponse } from "@/lib/server/status-stream/respond";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const channelTopic = cwdTopic(resolved.cwd);
  const topics = parseStatusTopics(new URL(req.url).searchParams.get("topics"));
  if (topics.some((topic) => topic !== channelTopic)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  return statusEventResponse(req, topics);
}
