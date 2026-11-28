import { NextResponse } from "next/server";
import { deriveH5Surface } from "@/lib/shared/h5-surface";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(deriveH5Surface(resolved.config));
}
