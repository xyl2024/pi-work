import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import type { SystemPromptSessionContext } from "@/lib/server/system-prompt/segments";
import type { SandboxMode } from "@/lib/shared/sandbox-policy";

export const READ_ONLY_SANDBOX =
  "Sandbox mode: read-only. You can read files but cannot write, modify or delete anything.";

export function sandboxPolicyIn(mode: SandboxMode, cwd = "/work/project") {
  return resolveSandboxPolicy({ mode, approval: "ask" }, cwd);
}

export function promptContext(overrides: Partial<SystemPromptSessionContext> = {}): SystemPromptSessionContext {
  return {
    channel: "default",
    sandboxPolicy: sandboxPolicyIn("read-only"),
    sessionHasTool: () => false,
    webGuidance: false,
    memoryBlock: null,
    visualReplies: false,
    overrideText: null,
    ...overrides,
  };
}

export function hasTools(names: readonly string[]) {
  const present = new Set(names);
  return (name: string) => present.has(name);
}
