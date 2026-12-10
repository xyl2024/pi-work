import { NextResponse } from "next/server";
import { pushActivity } from "@/lib/server/channels/activity";
import { getChannel, updateChannel, type ChannelPatch } from "@/lib/server/channels";
import { validateWorkspaceId, WorkspaceError } from "@/lib/server/channels/workspace";
import { channelExecutionChanges, encodeChannelConfigChange } from "@/lib/shared/channel-config-change";
import {
  channelExecutionConfigOf,
  isChannelSandboxOption,
  isThinkingLevelOption,
  parseChannelToolSelection,
} from "@/lib/shared/channel-execution-config";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ channelId: string }> };

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

export async function POST(req: Request, { params }: Params) {
  const { channelId } = await params;
  const before = getChannel(channelId);
  if (!before) return NextResponse.json({ error: "not_found" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return badRequest("invalid_json");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return badRequest("invalid_json");

  const patch: ChannelPatch = {};

  if ("workspaceId" in body) {
    if (typeof body.workspaceId !== "string") return badRequest("invalid_workspace");
    try {
      patch.workspaceId = await validateWorkspaceId(body.workspaceId);
      patch.currentSessionId = null;
    } catch (err) {
      return badRequest(err instanceof WorkspaceError ? err.code : "workspace_invalid");
    }
  }

  const hasProvider = "modelProvider" in body;
  const hasModelId = "modelId" in body;
  if (hasProvider || hasModelId) {
    const provider = body.modelProvider;
    const modelId = body.modelId;
    const providerOk = provider === null || (typeof provider === "string" && provider.trim().length > 0);
    const modelIdOk = modelId === null || (typeof modelId === "string" && modelId.trim().length > 0);
    if (!hasProvider || !hasModelId || !providerOk || !modelIdOk) return badRequest("invalid_model");
    if ((provider === null) !== (modelId === null)) return badRequest("invalid_model");
    patch.modelProvider = provider as string | null;
    patch.modelId = modelId as string | null;
  }

  if ("thinkingLevel" in body) {
    const level = body.thinkingLevel;
    if (level !== null && !isThinkingLevelOption(level)) return badRequest("invalid_thinking_level");
    patch.thinkingLevel = level as string | null;
  }

  if ("toolNames" in body) {
    const toolNames = parseChannelToolSelection(body.toolNames);
    if (!toolNames) return badRequest("invalid_tool_names");
    patch.toolNames = toolNames;
  }

  if ("sandboxPolicy" in body) {
    if (!isChannelSandboxOption(body.sandboxPolicy)) return badRequest("invalid_sandbox_policy");
    patch.sandboxPolicy = { mode: body.sandboxPolicy.mode, approval: body.sandboxPolicy.approval };
  }

  const channel = updateChannel(channelId, patch);
  if (!channel) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const changes = channelExecutionChanges(channelExecutionConfigOf(before), channelExecutionConfigOf(channel));
  if (changes.length > 0) {
    pushActivity(channelId, { kind: "config_changed", detail: encodeChannelConfigChange(changes) });
  }

  return NextResponse.json({ channel });
}
