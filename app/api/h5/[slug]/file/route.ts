import { handleH5FileRead } from "@/lib/server/open-management/h5-files";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  return await handleH5FileRead(req, slug);
}
