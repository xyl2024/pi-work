import { NextResponse } from "next/server";
import { h5SurfaceOf } from "@/lib/server/open-management/h5-surface";

type RouteContext = { params: Promise<{ slug: string }> };

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  const surface = h5SurfaceOf(slug);
  if (!surface) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(surface);
}
