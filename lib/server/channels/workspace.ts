import { existsSync, statSync } from "fs";
import { ensurePathAllowed, getAllowedRoots, isPathAllowed } from "@/lib/server/file-access";

export class WorkspaceError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export async function channelWorkspaceAvailable(workspaceId: string | null): Promise<boolean | null> {
  if (!workspaceId) return null;
  try {
    if (!existsSync(workspaceId) || !statSync(workspaceId).isDirectory()) return false;
    return isPathAllowed(workspaceId, await getAllowedRoots());
  } catch {
    return false;
  }
}

export async function validateWorkspaceId(workspaceId: string): Promise<string> {
  const trimmed = workspaceId.trim();
  if (!trimmed) throw new WorkspaceError("workspace_required");
  if (!existsSync(trimmed)) throw new WorkspaceError("workspace_not_found");
  if (!statSync(trimmed).isDirectory()) throw new WorkspaceError("workspace_not_directory");
  if (!(await ensurePathAllowed(trimmed))) throw new WorkspaceError("workspace_not_allowed");
  return trimmed;
}
