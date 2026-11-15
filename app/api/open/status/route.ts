import { handleOpenApiStatus } from "@/lib/server/open-api/open-api-service";

export async function GET(req: Request) {
  return await handleOpenApiStatus(req);
}
