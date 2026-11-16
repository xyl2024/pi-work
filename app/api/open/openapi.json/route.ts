import { openApiSpec } from "@/lib/shared/open-api-openapi";

export async function GET() {
  return Response.json(openApiSpec());
}
