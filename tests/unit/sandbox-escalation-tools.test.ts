import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createPiWorkBashTool } from "@/lib/server/pi-shell-tools";
import { createPiWorkEditTool, createPiWorkReadTool, createPiWorkWriteTool } from "@/lib/server/pi-work-fs-tools";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import type { SandboxBackend, SandboxBackends, ShellArgv } from "@/lib/server/sandbox/backend";
import type { ResolvedSandboxPolicy } from "@/lib/server/sandbox/policy";
import type { EscalationAsk, EscalationAsker } from "@/lib/server/sandbox/escalation";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { sandboxDenialMarker } from "@/lib/shared/sandbox-denial";

interface TextResult {
  content: Array<{ type: string; text?: string }>;
  structuredContent?: { sandbox?: Record<string, unknown> };
  isError?: boolean;
}

const CWD = process.cwd();
const WORKSPACE_WRITE: SandboxPolicy = { mode: "workspace-write", approval: "ask" };
let dataDir: string;
const created: string[] = [];

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-escalation-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterAll(() => {
  getBackgroundShellJobs().killSessionJobs(escalationSession);
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

afterEach(() => {
  while (created.length > 0) rmSync(created.pop()!, { recursive: true, force: true });
});

const escalationSession = `escalation-${Math.random().toString(36).slice(2, 8)}`;

function toolContext(cwd: string): ExtensionToolContext {
  return {
    cwd,
    sessionManager: { getSessionId: () => escalationSession, getSessionFile: () => null },
  } as unknown as ExtensionToolContext;
}

function textOf(result: TextResult): string {
  return result.content.map((part) => part.text ?? "").join("\n");
}

function backendsOf(backend: SandboxBackend | null): SandboxBackends {
  return { resolve: async () => (backend ? { kind: "backend", backend } : { kind: "none", reason: "none here" }) };
}

function refusingBackends(): SandboxBackends {
  return {
    resolve: async () => {
      throw new Error("full access must not probe a backend");
    },
  };
}

function wrappingBackend(seen: ShellArgv[]): SandboxBackend {
  return {
    name: "fake",
    async confine(argv) {
      seen.push(argv);
      return { command: argv.command, args: [argv.args[0], String(argv.args[1])], enforcement: "full" };
    },
  };
}

function recordingAsker(verdict: "allow" | "allow-session" | "reject" | "cancel") {
  const seen: EscalationAsk[] = [];
  const ask: EscalationAsker = async (request) => {
    seen.push(request);
    if (verdict === "allow") return { decision: "allow", scope: "once" };
    if (verdict === "allow-session") return { decision: "allow", scope: "session" };
    if (verdict === "reject") return { decision: "deny", reason: "Denied by user: the escalation to full-access mode" };
    return { decision: "deny", reason: "Denied: the approval request was cancelled before anyone answered." };
  };
  return { ask, seen };
}

function bashTool(input: { ask: EscalationAsker | null; backends: SandboxBackends; mode?: SandboxPolicy["mode"] }) {
  return createPiWorkBashTool(CWD, {
    sandboxPolicy: () => ({ ...WORKSPACE_WRITE, mode: input.mode ?? "workspace-write" }),
    sandboxBackends: input.backends,
    escalation: input.ask,
  });
}

const ESCALATE = { sandbox_permissions: "full-access", justification: "the toolchain lives outside the project" };

describe("a bash call that asks for a wider mode", () => {
  it("runs that call under the wider mode once the user allows it", async () => {
    const { ask, seen } = recordingAsker("allow");

    const result = (await bashTool({ ask, backends: refusingBackends() }).execute!(
      "call-1",
      { ...ESCALATE, command: "echo escalated", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      toolCallId: "call-1",
      currentMode: "workspace-write",
      targetMode: "full-access",
      justification: "the toolchain lives outside the project",
    });
    expect(textOf(result)).toContain("escalated");
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "full-access",
      denied: false,
      enforcement: "none",
      failure: null,
    });
  });

  it("does not run the command when the user rejects, and names the refusal", async () => {
    const marker = join(dataDir, `rejected-${Math.random().toString(36).slice(2, 8)}`);
    const { ask } = recordingAsker("reject");

    const result = (await bashTool({ ask, backends: backendsOf(wrappingBackend([])) }).execute!(
      "call-2",
      { ...ESCALATE, command: `touch ${marker}`, description: "touch a file" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(existsSync(marker)).toBe(false);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(sandboxDenialMarker("workspace-write"));
    expect(textOf(result)).toContain("Denied by user: the escalation to full-access mode");
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: true,
      enforcement: "none",
      failure: null,
    });
  });

  it("refuses a cancelled approval instead of hanging the call", async () => {
    const { ask } = recordingAsker("cancel");

    const result = (await bashTool({ ask, backends: backendsOf(wrappingBackend([])) }).execute!(
      "call-3",
      { ...ESCALATE, command: "echo cancelled", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("cancelled");
  });

  it("goes back to the session's mode on the next call, with no approval needed", async () => {
    const seenArgv: ShellArgv[] = [];
    const { ask, seen } = recordingAsker("allow");
    const tool = bashTool({ ask, backends: backendsOf(wrappingBackend(seenArgv)) });

    await tool.execute!(
      "call-4",
      { ...ESCALATE, command: "echo first", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    );
    const second = (await tool.execute!(
      "call-5",
      { command: "echo second", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(seen).toHaveLength(1);
    expect(seenArgv).toHaveLength(1);
    expect(second.structuredContent?.sandbox).toMatchObject({ mode: "workspace-write" });
  });

  it("runs without asking when the target is the session's own mode", async () => {
    const { ask, seen } = recordingAsker("allow");
    const seenArgv: ShellArgv[] = [];

    const result = (await bashTool({ ask, backends: backendsOf(wrappingBackend(seenArgv)) }).execute!(
      "call-6",
      {
        sandbox_permissions: "workspace-write",
        justification: "touch a file in the project",
        command: "echo same",
        description: "greet",
      },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(seen).toEqual([]);
    expect(result.structuredContent?.sandbox).toMatchObject({ mode: "workspace-write", denied: false });
  });

  it("reports a parameter error without opening a gate", async () => {
    const { ask, seen } = recordingAsker("allow");

    const result = (await bashTool({ ask, backends: backendsOf(wrappingBackend([])) }).execute!(
      "call-7",
      { sandbox_permissions: "full-access", command: "echo nope", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(seen).toEqual([]);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('sandbox_permissions "full-access" needs a justification in the same call');
    expect(textOf(result)).not.toContain(sandboxDenialMarker("workspace-write"));
  });
});

function fsPolicy(roots: string[]): ResolvedSandboxPolicy {
  return { mode: "workspace-write", approval: "ask", writableRoots: { kind: "within", roots }, readOnlyRoots: [] };
}

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  created.push(dir);
  return dir;
}

describe("a file call that asks for a wider mode", () => {
  it("writes outside the writable root only when the user allows it for that call", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const outside = tempDir("pi-work-escalation-outside-");
    const target = join(outside, "escaped.md");
    const { ask } = recordingAsker("allow");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    const result = (await tool.execute(
      "call-8",
      { path: target, content: "free", ...ESCALATE },
      undefined,
      undefined,
      toolContext(cwd),
    )) as TextResult;

    expect(readFileSync(target, "utf-8")).toBe("free");
    expect(result.structuredContent?.sandbox).toMatchObject({ mode: "full-access", denied: false });
  });

  it("leaves the file untouched and reports the same refusal marker when the user rejects", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const outside = tempDir("pi-work-escalation-outside-");
    const target = join(outside, "escaped.md");
    const { ask } = recordingAsker("reject");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    const result = (await tool.execute(
      "call-9",
      { path: target, content: "free", ...ESCALATE },
      undefined,
      undefined,
      toolContext(cwd),
    )) as TextResult;

    expect(existsSync(target)).toBe(false);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(sandboxDenialMarker("workspace-write"));
    expect(textOf(result)).toContain("Denied by user: the escalation to full-access mode");
    expect(result.structuredContent?.sandbox).toMatchObject({ mode: "workspace-write", denied: true });
  });

  it("does not ask again on the next file call, which stays confined", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const outside = tempDir("pi-work-escalation-outside-");
    const target = join(outside, "second.md");
    const { ask, seen } = recordingAsker("allow");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    await tool.execute(
      "call-10",
      { path: join(cwd, "inside.md"), content: "hi", ...ESCALATE },
      undefined,
      undefined,
      toolContext(cwd),
    );
    const second = (await tool.execute(
      "call-11",
      { path: target, content: "nope" },
      undefined,
      undefined,
      toolContext(cwd),
    )) as TextResult;

    expect(seen).toHaveLength(1);
    expect(existsSync(target)).toBe(false);
    expect(textOf(second)).toContain(sandboxDenialMarker("workspace-write"));
  });

  it("hands the escalation parameters to the model as one pair, and only where a denial can happen", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const { ask } = recordingAsker("allow");
    const write = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });
    const read = createPiWorkReadTool(cwd, () => fsPolicy([cwd]));
    const propertiesOf = (tool: { parameters: unknown }) =>
      (tool.parameters as { properties: Record<string, unknown> }).properties;

    for (const name of ["sandbox_permissions", "justification"]) {
      expect(propertiesOf(write)[name]).toBeDefined();
      expect(propertiesOf(createPiWorkBashTool(CWD))[name]).toBeDefined();
      expect(propertiesOf(read)[name]).toBeUndefined();
    }
  });

  it("keeps an ordinary edit inside the project working", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const target = join(cwd, "note.md");
    writeFileSync(target, "before");
    const { ask, seen } = recordingAsker("allow");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    await tool.execute("call-12", { path: target, content: "after" }, undefined, undefined, toolContext(cwd));

    expect(readFileSync(target, "utf-8")).toBe("after");
    expect(seen).toEqual([]);
  });
});

const STALE_APPROVAL_WORDING = ["nothing is remembered", "for that call only", "approves it once"];

function modelFacingTextOf(tool: {
  description: string;
  promptGuidelines?: readonly string[];
  parameters: unknown;
}): string {
  const properties = (tool.parameters as { properties: Record<string, { description?: string }> }).properties;
  return [
    tool.description,
    ...(tool.promptGuidelines ?? []),
    ...Object.values(properties).map((property) => property?.description ?? ""),
  ].join("\n");
}

function bothFamiliesText(): Record<string, string> {
  const cwd = tempDir("pi-work-escalation-wording-");
  const policy = () => fsPolicy([cwd]);
  const { ask } = recordingAsker("allow");
  return {
    bash: modelFacingTextOf(createPiWorkBashTool(CWD, { escalation: ask })),
    write: modelFacingTextOf(createPiWorkWriteTool(cwd, policy, { escalation: ask })),
    edit: modelFacingTextOf(createPiWorkEditTool(cwd, policy, { escalation: ask })),
  };
}

describe("what the tools tell the model about an approval", () => {
  it("stops claiming an approval is forgotten once the call is over", () => {
    for (const [family, text] of Object.entries(bothFamiliesText())) {
      for (const stale of STALE_APPROVAL_WORDING) {
        expect(text.toLowerCase(), family).not.toContain(stale);
      }
    }
  });

  it("names both outcomes of an approval and says a repeat request is pointless", () => {
    for (const [family, text] of Object.entries(bothFamiliesText())) {
      expect(text, family).toMatch(/this call alone/i);
      expect(text, family).toMatch(/whole session/i);
      expect(text, family).toMatch(/no need to ask again|do not ask again|without asking again/i);
    }
  });
});

const SESSION_SWITCH_NOTICE = /this session[^.]*full-access[^.]*|full-access[^.]*this session[^.]*/i;

describe("what the result of a session-wide approval carries", () => {
  it("tells the model the whole session now runs at the widened mode", async () => {
    const { ask } = recordingAsker("allow-session");

    const result = (await bashTool({ ask, backends: refusingBackends() }).execute!(
      "call-20",
      { ...ESCALATE, command: "echo escalated", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("escalated");
    expect(textOf(result)).toMatch(SESSION_SWITCH_NOTICE);
    expect(textOf(result)).toMatch(/do not ask again|no need to ask again/i);
    expect(result.structuredContent?.sandbox).toMatchObject({ mode: "full-access", denied: false });
  });

  it("leaves a one-call approval without any session-wide notice", async () => {
    const { ask } = recordingAsker("allow");

    const result = (await bashTool({ ask, backends: refusingBackends() }).execute!(
      "call-21",
      { ...ESCALATE, command: "echo escalated", description: "greet" },
      undefined,
      undefined,
      toolContext(CWD),
    )) as TextResult;

    expect(textOf(result)).toContain("escalated");
    expect(textOf(result)).not.toMatch(/do not ask again|no need to ask again/i);
  });

  it("carries the same notice on a file call the whole session may now write", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const outside = tempDir("pi-work-escalation-outside-");
    const target = join(outside, "session-wide.md");
    const { ask } = recordingAsker("allow-session");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    const result = (await tool.execute(
      "call-22",
      { path: target, content: "free", ...ESCALATE },
      undefined,
      undefined,
      toolContext(cwd),
    )) as TextResult;

    expect(readFileSync(target, "utf-8")).toBe("free");
    expect(textOf(result)).toMatch(SESSION_SWITCH_NOTICE);
    expect(textOf(result)).toMatch(/do not ask again|no need to ask again/i);
  });

  it("leaves a one-call file approval without the notice", async () => {
    const cwd = tempDir("pi-work-escalation-cwd-");
    const outside = tempDir("pi-work-escalation-outside-");
    const target = join(outside, "one-call.md");
    const { ask } = recordingAsker("allow");
    const tool = createPiWorkWriteTool(cwd, () => fsPolicy([cwd]), { escalation: ask });

    const result = (await tool.execute(
      "call-23",
      { path: target, content: "free", ...ESCALATE },
      undefined,
      undefined,
      toolContext(cwd),
    )) as TextResult;

    expect(readFileSync(target, "utf-8")).toBe("free");
    expect(textOf(result)).not.toMatch(/do not ask again|no need to ask again/i);
  });
});
