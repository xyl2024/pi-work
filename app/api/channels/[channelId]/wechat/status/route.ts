import { NextResponse } from "next/server";
import { getChannel, isRunning } from "@/lib/server/channels";
import { getWorkerHealth } from "@/lib/server/channels/health";
import { channelWorkspaceAvailable } from "@/lib/server/channels/workspace";
import { loadChannelAccount } from "@/lib/server/channels/credentials";
import { channelWorkerHealthView } from "@/lib/shared/channels-health";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await params;
  const channel = getChannel(channelId);
  if (!channel) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const account = loadChannelAccount(channelId);

  return NextResponse.json({
    channel,
    configured: Boolean(account),
    accountId: account?.accountId ?? null,
    userId: account?.userId ?? channel.userId ?? null,
    status: channel.status,
    currentWorkspaceId: channel.workspaceId,
    currentSessionId: channel.currentSessionId,
    workspaceAvailable: await channelWorkspaceAvailable(channel.workspaceId),
    monitorRunning: isRunning(channelId),
    health: channelWorkerHealthView(getWorkerHealth(channelId), Date.now()),
  });
}
