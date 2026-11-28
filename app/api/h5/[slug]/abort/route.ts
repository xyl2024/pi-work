import { handleH5Abort } from "@/lib/server/open-management/h5-service";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  return await handleH5Abort(req, slug);
}
