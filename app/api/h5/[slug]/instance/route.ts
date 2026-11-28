import { NextResponse } from "next/server";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { registerH5Instance, releaseH5Instance } from "@/lib/server/open-management/h5-instances";
import {
  releaseH5InstanceBinding,
  releaseIdleH5Sessions,
} from "@/lib/server/open-management/h5-service";

type RouteContext = { params: Promise<{ slug: string }> };

export async function POST(req: Request, { params }: RouteContext): Promise<Response> {
  const { slug } = await params;
  if (!resolveH5ChannelBySlug(slug)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const payload =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const instanceId = typeof payload.instanceId === "string" ? payload.instanceId.trim() : "";
  if (!instanceId) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  if (payload.action === "release") {
    releaseH5Instance(slug, instanceId);
    releaseH5InstanceBinding(slug, instanceId);
    return NextResponse.json({ released: true });
  }

  releaseIdleH5Sessions(Date.now());
  const registered = registerH5Instance(slug, instanceId);
  if (!registered.ok) return NextResponse.json({ error: "busy" }, { status: 503 });
  return NextResponse.json({ active: registered.active });
}
