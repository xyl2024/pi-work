import { NextResponse } from "next/server";
import { machineOsName, sessionUsageSummary } from "@/lib/server/status-bar";
import { currentInteractiveShellName } from "@/lib/server/interactive-shell";
import { resolveH5ChannelBySlug } from "@/lib/server/open-api/credentials";
import { readH5SessionMapping } from "@/lib/server/open-management/h5-sessions";
import type { StatusBarSnapshot } from "@/lib/shared/status-bar-format";

export async function handleH5StatusBar(req: Request, slug: string): Promise<Response> {
  const resolved = resolveH5ChannelBySlug(slug);
  if (!resolved) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const instanceId = new URL(req.url).searchParams.get("instance");
  const mapping = instanceId ? readH5SessionMapping(slug, instanceId) : null;
  const payload: StatusBarSnapshot = {
    os: machineOsName(),
    shell: currentInteractiveShellName(),
    session: sessionUsageSummary(mapping?.sessionId ?? null),
  };
  return NextResponse.json(payload);
}
