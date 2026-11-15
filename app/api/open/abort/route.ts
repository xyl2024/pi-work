import { handleOpenApiAbort } from "@/lib/server/open-api/open-api-service";

export async function POST(req: Request) {
  return await handleOpenApiAbort(req);
}
