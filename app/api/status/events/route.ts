import { parseStatusTopics } from "@/lib/shared/status-stream";
import { statusEventResponse } from "@/lib/server/status-stream/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const topics = parseStatusTopics(new URL(req.url).searchParams.get("topics"));
  return statusEventResponse(req, topics);
}
