export interface ChannelWorkspaceChoiceSources {
  current: string | null;
  allowedRoots: readonly string[];
  recentCwds: readonly string[];
}

export function mergeChannelWorkspaceChoices({
  current,
  allowedRoots,
  recentCwds,
}: ChannelWorkspaceChoiceSources): string[] {
  const choices: string[] = [];
  for (const path of [current, ...allowedRoots, ...recentCwds]) {
    if (path && !choices.includes(path)) choices.push(path);
  }
  return choices;
}
