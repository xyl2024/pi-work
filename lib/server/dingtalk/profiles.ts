import {
  describeDingTalkDwsFailure,
  normalizeDingTalkProfiles,
  type DingTalkProfileList,
} from "@/lib/shared/dingtalk-auth";
import { defaultDingTalkDwsRunner, type DingTalkDwsRunner } from "./dws";

export const DWS_PROFILE_LIST_ARGV = ["profile", "list", "-f", "json"] as const;
export const DWS_AUTH_LOGOUT_ARGV = ["auth", "logout", "-y"] as const;

export function dwsProfileSwitchArgv(id: string): readonly string[] {
  return ["profile", "switch", id, "-y"];
}

export interface DingTalkDwsFailure {
  ok: false;
  detail: string;
}

export type DingTalkProfilesRead = { ok: true; list: DingTalkProfileList } | DingTalkDwsFailure;

export type DingTalkActionOutcome = { ok: true } | DingTalkDwsFailure;

export async function readDingTalkProfiles(
  runner: DingTalkDwsRunner = defaultDingTalkDwsRunner,
): Promise<DingTalkProfilesRead> {
  const output = await runner.run(DWS_PROFILE_LIST_ARGV);
  const list = normalizeDingTalkProfiles(output);
  return list === null ? { ok: false, detail: describeDingTalkDwsFailure(output) } : { ok: true, list };
}

export async function switchDingTalkProfile(
  id: string,
  runner: DingTalkDwsRunner = defaultDingTalkDwsRunner,
): Promise<DingTalkActionOutcome> {
  return runDwsAction(dwsProfileSwitchArgv(id), runner);
}

export async function signOutDingTalkAccount(
  runner: DingTalkDwsRunner = defaultDingTalkDwsRunner,
): Promise<DingTalkActionOutcome> {
  return runDwsAction(DWS_AUTH_LOGOUT_ARGV, runner);
}

async function runDwsAction(
  argv: readonly string[],
  runner: DingTalkDwsRunner,
): Promise<DingTalkActionOutcome> {
  const output = await runner.run(argv);
  if (output.exitCode === 0) return { ok: true };
  return { ok: false, detail: describeDingTalkDwsFailure(output) };
}
