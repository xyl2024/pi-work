import { handleH5StatusBar } from "@/lib/server/open-management/h5-status-bar";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  return await handleH5StatusBar(req, slug);
}
