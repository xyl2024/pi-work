import type { LoginPhase } from "./channels-login";

export const CHANNELS_GUARDED_PHASES: readonly LoginPhase[] = [
  "waiting",
  "scanned",
  "verifying",
];

export function isChannelsLeaveGuarded(phase: LoginPhase | null): boolean {
  return phase !== null && CHANNELS_GUARDED_PHASES.includes(phase);
}

export interface ChannelFormDraft {
  nameDraft: string;
  workspaceDraft: string | null;
}

export interface ChannelsDraft extends ChannelFormDraft {
  renameDraft: string | null;
  channelName: string | null;
}

export function isChannelFormDraftDirty(draft: ChannelFormDraft): boolean {
  return draft.nameDraft.trim() !== "" || draft.workspaceDraft !== null;
}

export function isChannelRenameDirty(renameDraft: string | null, channelName: string | null): boolean {
  if (renameDraft === null || channelName === null) return false;
  const trimmed = renameDraft.trim();
  return trimmed !== "" && trimmed !== channelName;
}

export function countChannelsDraftChanges(draft: ChannelsDraft): number {
  let count = 0;
  if (isChannelFormDraftDirty(draft)) count += 1;
  if (isChannelRenameDirty(draft.renameDraft, draft.channelName)) count += 1;
  return count;
}

export function isChannelsLeaveDirty(input: ChannelsDraft & { loginPhase: LoginPhase | null }): boolean {
  return isChannelsLeaveGuarded(input.loginPhase) || countChannelsDraftChanges(input) > 0;
}
