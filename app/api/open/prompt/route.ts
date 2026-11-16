import { handleOpenApiPrompt } from "@/lib/server/open-api/open-api-service";

export async function POST(req: Request) {
  return await handleOpenApiPrompt(req);
}
