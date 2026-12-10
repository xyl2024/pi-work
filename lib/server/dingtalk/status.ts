import { normalizeDingTalkAuth, type DingTalkAuthStatus } from "@/lib/shared/dingtalk-auth";
import { defaultDingTalkDwsRunner, type DingTalkDwsRunner } from "./dws";

export const DWS_AUTH_STATUS_ARGV = ["auth", "status", "--readonly", "-f", "json"] as const;

export async function readDingTalkAuthStatus(
  runner: DingTalkDwsRunner = defaultDingTalkDwsRunner,
): Promise<DingTalkAuthStatus> {
  const output = await runner.run(DWS_AUTH_STATUS_ARGV);
  return normalizeDingTalkAuth(output);
}
