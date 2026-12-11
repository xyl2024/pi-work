import { describe, expect, it } from "vitest";
import { buildCommands, type CommandContext } from "@/lib/client/commands";
import type { SandboxMode, SandboxPolicy } from "@/lib/shared/sandbox-policy";

function makeContext(
  over: {
    sandboxPolicy?: SandboxPolicy;
    setSandboxMode?: ((mode: SandboxMode) => void) | undefined;
  } = {},
) {
  const calls: SandboxMode[] = [];
  const hasHandler = "setSandboxMode" in over;
  const ctx = {
    setTheme: () => {},
    setLocale: () => {},
    newSession: () => {},
    openSettings: () => {},
    openCwdPicker: () => {},
    toggleSidebar: () => {},
    toggleRightPanel: () => {},
    togglePanel: () => {},
    agentControls: {
      abortStreaming: () => {},
      isStreaming: false,
      sandboxPolicy: over.sandboxPolicy ?? { mode: "workspace-write", approval: "ask" },
      ...(hasHandler
        ? { setSandboxMode: over.setSandboxMode }
        : { setSandboxMode: (mode: SandboxMode) => calls.push(mode) }),
    },
    hasSession: true,
  } as unknown as CommandContext;
  return { ctx, calls };
}

const sandboxCommand = (ctx: CommandContext) =>
  buildCommands(ctx, (key) => key).find((cmd) => cmd.id === "session.sandbox_mode");

describe("the sandbox-mode palette entry", () => {
  it("names the next mode a session can move to", () => {
    const { ctx } = makeContext();

    expect(sandboxCommand(ctx)?.title).toBe("Switch to: Full access");
    expect(sandboxCommand(ctx)?.group).toBe("Session");
  });

  it("keeps cycling through the three modes", () => {
    expect(sandboxCommand(makeContext({ sandboxPolicy: { mode: "read-only", approval: "ask" } }).ctx)?.title).toBe(
      "Switch to: Write this project",
    );
    expect(sandboxCommand(makeContext({ sandboxPolicy: { mode: "full-access", approval: "never" } }).ctx)?.title).toBe(
      "Switch to: Read-only",
    );
  });

  it("is absent when the session commandeers its own policy", () => {
    const { ctx } = makeContext({ setSandboxMode: undefined });

    expect(sandboxCommand(ctx)).toBeUndefined();
  });

  it("is absent when the active ChatWindow registered no handler", () => {
    const ctx = {
      ...makeContext().ctx,
      agentControls: { abortStreaming: () => {}, isStreaming: false },
    } as unknown as CommandContext;

    expect(sandboxCommand(ctx)).toBeUndefined();
  });

  it("switches the mode through the handler, calling run() the way the palette does", () => {
    const { ctx, calls } = makeContext();

    void sandboxCommand(ctx)?.run(undefined as never);
    expect(calls).toEqual(["full-access"]);
  });

  it("cycles back to read-only from full access", () => {
    const { ctx, calls } = makeContext({
      sandboxPolicy: { mode: "full-access", approval: "never" },
    });

    void sandboxCommand(ctx)?.run(undefined as never);
    expect(calls).toEqual(["read-only"]);
  });
});
