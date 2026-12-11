import {
  normalizeDingTalkAuth,
  withDingTalkTokenState,
  type DingTalkAuthSnapshot,
  type DingTalkDwsOutput,
} from "@/lib/shared/dingtalk-auth";
import { defaultDingTalkDwsRunner, type DingTalkDwsRunner } from "./dws";

export const DWS_AUTH_STATUS_ARGV = ["auth", "status", "--readonly", "-f", "json"] as const;
export const DWS_VERSION_ARGV = ["--version"] as const;

export async function readDingTalkAuthStatus(
  runner: DingTalkDwsRunner = defaultDingTalkDwsRunner,
): Promise<DingTalkAuthSnapshot> {
  const authOutput = await runner.run(DWS_AUTH_STATUS_ARGV);
  const versionOutput: DingTalkDwsOutput | null = authOutput.notFound
    ? null
    : await runner.run(DWS_VERSION_ARGV);
  return withDingTalkTokenState(
    normalizeDingTalkAuth(authOutput, versionOutput),
    Date.now(),
  );
}
