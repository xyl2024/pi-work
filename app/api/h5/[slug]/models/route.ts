import { NextResponse } from "next/server";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5ModelCatalog } from "@/lib/server/open-management/h5-models";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: RouteContext) {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const catalog = await readH5ModelCatalog(resolved.cwd, resolved.config.allowedModels);
  return NextResponse.json(catalog);
}
