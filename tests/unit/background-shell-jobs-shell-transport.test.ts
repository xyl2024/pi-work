import { describe, expect, it, vi } from "vitest";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return {
    ...actual,
    getShellConfig: () => ({
      shell: "/bin/bash",
      args: ["-c", `eval -- "unset ${actual.SHELL_COMMAND_ENV_VAR}; $${actual.SHELL_COMMAND_ENV_VAR}"`],
      commandTransport: "env" as const,
    }),
  };
});

const { createPiWorkBashTool } = await import("@/lib/server/pi-shell-tools");

interface TextResult {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

const CWD = process.cwd();

function toolContext(): ExtensionToolContext {
  return {
    cwd: CWD,
    sessionManager: { getSessionId: () => "session-transport", getSessionFile: () => null },
  } as unknown as ExtensionToolContext;
}

function textOf(result: TextResult): string {
  return result.content.map((part) => part.text ?? "").join("\n");
}

async function bash(params: Record<string, unknown>): Promise<TextResult> {
  return (await createPiWorkBashTool(CWD).execute!("call", params, undefined, undefined, toolContext())) as TextResult;
}

describe("bash on a shell that takes the command through the environment", () => {
  it("runs the command when the shell config uses the env transport", async () => {
    const result = await bash({ command: "printf '%s' via-env-transport", timeout: 5, description: "env transport" });

    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("via-env-transport");
  });

  it("keeps the command variable out of the child environment", async () => {
    const result = await bash({
      command: 'echo "[${PI_BASH_COMMAND:-unset}]"',
      timeout: 5,
      description: "env transport",
    });

    expect(textOf(result)).toContain("[unset]");
  });
});
