import { createWorktreeMutationWatch, type WorktreeMutationWatch } from "@/lib/shared/git-invalidation";
import type { SessionEvent } from "@/lib/shared/session-events";
import { cwdTopic } from "@/lib/shared/status-stream";
import { notifyStatus } from "./events";

const watches = new Map<string, WorktreeMutationWatch>();

function watchFor(sessionId: string): WorktreeMutationWatch {
  let watch = watches.get(sessionId);
  if (!watch) {
    watch = createWorktreeMutationWatch();
    watches.set(sessionId, watch);
  }
  return watch;
}

export function signalWorktreeMutations(
  sessionId: string,
  cwd: string | null,
  event: SessionEvent,
): void {
  const watched = watchFor(sessionId);
  if (watched.observe(event) === "none") return;
  if (!cwd) return;
  notifyStatus(cwdTopic(cwd));
}

export function forgetWorktreeSignals(sessionId: string): void {
  watches.delete(sessionId);
}
