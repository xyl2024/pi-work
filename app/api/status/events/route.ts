import { statusTopicsOfUrl } from "@/lib/shared/status-stream";
import { statusEventResponse } from "@/lib/server/status-stream/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const topics = statusTopicsOfUrl(req.url);
  return statusEventResponse(req, topics);
}
