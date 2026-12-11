import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { createPiWorkBashTool } from "@/lib/server/pi-shell-tools";
import { waitCommandTool } from "@/lib/server/wait-command-tool";
import { getBackgroundShellJobs } from "@/lib/server/background-shell-jobs";
import type { SandboxBackend, SandboxBackends, ShellArgv } from "@/lib/server/sandbox/backend";
import type { SandboxPolicy } from "@/lib/shared/sandbox-policy";
import { sandboxDenialText } from "@/lib/shared/sandbox-denial";

interface TextResult {
  content: Array<{ type: string; text?: string }>;
  structuredContent?: { sandbox?: Record<string, unknown> };
  isError?: boolean;
}

const CWD = process.cwd();
const sessions = new Map<string, string>();
let dataDir: string;

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), "pi-work-sandbox-exec-"));
  process.env.PI_WORK_DATA_DIR = dataDir;
});

afterAll(() => {
  const jobs = getBackgroundShellJobs();
  for (const sessionId of sessions.values()) jobs.killSessionJobs(sessionId);
  delete process.env.PI_WORK_DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

function session(label: string): string {
  const existing = sessions.get(label);
  if (existing) return existing;
  const id = `sandbox-${label}-${Math.random().toString(36).slice(2, 8)}`;
  sessions.set(label, id);
  return id;
}

function toolContext(sessionId: string): ExtensionToolContext {
  return {
    cwd: CWD,
    sessionManager: { getSessionId: () => sessionId, getSessionFile: () => null },
  } as unknown as ExtensionToolContext;
}

function textOf(result: { content: ReadonlyArray<{ type: string; text?: string }> }): string {
  return result.content.map((part) => part.text ?? "").join("\n");
}

function toolWith(input: { policy: SandboxPolicy; backends?: SandboxBackends }) {
  return createPiWorkBashTool(CWD, {
    sandboxPolicy: () => input.policy,
    ...(input.backends ? { sandboxBackends: input.backends } : {}),
  });
}

function backendsOf(backend: SandboxBackend | null, reason = "no backend on this platform"): SandboxBackends {
  return { resolve: async () => (backend ? { kind: "backend", backend } : { kind: "none", reason }) };
}

function refusingBackends(): SandboxBackends {
  return {
    resolve: async () => {
      throw new Error("a backend must not be probed in full-access mode");
    },
  };
}

async function run(
  input: { policy: SandboxPolicy; backends?: SandboxBackends },
  params: Record<string, unknown>,
  sessionId: string,
): Promise<TextResult> {
  return (await toolWith(input).execute!("call", params, undefined, undefined, toolContext(sessionId))) as TextResult;
}

const WORKSPACE_WRITE: SandboxPolicy = { mode: "workspace-write", approval: "ask" };

function wrappingBackend(seen: ShellArgv[]): SandboxBackend {
  return {
    name: "fake",
    async confine(argv) {
      seen.push(argv);
      return {
        command: argv.command,
        args: [argv.args[0], `echo sandbox-wrapped\n${String(argv.args[1])}`],
        enforcement: "full",
      };
    },
  };
}

function fakingBackend(name: string, script: string): SandboxBackend {
  return {
    name,
    async confine(argv) {
      return { command: argv.command, args: [argv.args[0], script], enforcement: "full" };
    },
  };
}

describe("commands run through the sandbox backend", () => {
  it("wraps the argv at the single spawn point and reports the mode it ran under", async () => {
    const seen: ShellArgv[] = [];

    const result = await run(
      { policy: WORKSPACE_WRITE, backends: backendsOf(wrappingBackend(seen)) },
      { command: "echo hello", description: "greet" },
      session("wrap"),
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]?.args.at(-1)).toBe("echo hello");
    expect(textOf(result)).toContain("sandbox-wrapped");
    expect(textOf(result)).toContain("hello");
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "full",
      failure: null,
    });
  });

  it("does not spawn at all when the platform has no backend", async () => {
    const marker = join(dataDir, `no-backend-${Math.random().toString(36).slice(2, 8)}`);

    const result = await run(
      { policy: WORKSPACE_WRITE, backends: backendsOf(null, "bubblewrap (bwrap) was not found on PATH") },
      { command: `touch ${marker}`, description: "touch a file" },
      session("no-backend"),
    );

    expect(existsSync(marker)).toBe(false);
    expect(result.isError).toBe(true);
    expect(textOf(result).startsWith("[sandbox: unavailable]")).toBe(true);
    expect(textOf(result)).toContain("bubblewrap (bwrap) was not found on PATH");
    expect(textOf(result)).not.toMatch(/exited with code/);
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "none",
      failure: "no-backend",
    });
  });

  it("reports a broken backend as an environment failure rather than a policy denial", async () => {
    const marker = join(dataDir, `broken-${Math.random().toString(36).slice(2, 8)}`);
    const broken: SandboxBackend = {
      name: "bwrap",
      async confine() {
        throw new Error("Creating new namespace failed");
      },
    };

    const result = await run(
      { policy: WORKSPACE_WRITE, backends: backendsOf(broken) },
      { command: `touch ${marker}`, description: "touch a file" },
      session("broken"),
    );

    expect(existsSync(marker)).toBe(false);
    expect(textOf(result).startsWith("[sandbox: backend failed]")).toBe(true);
    expect(textOf(result)).not.toContain("[sandbox: file access denied");
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "none",
      failure: "backend-failed",
    });
  });

  it("turns the backend's own denial signature into the fixed marker with the escalation hint", async () => {
    const result = await run(
      {
        policy: WORKSPACE_WRITE,
        backends: backendsOf(fakingBackend("bwrap", "echo 'touch: /etc/x: Read-only file system' 1>&2; exit 1")),
      },
      { command: "touch /etc/x", description: "touch outside the project" },
      session("denied"),
    );

    const text = textOf(result);
    expect(text).toContain("[sandbox: file access denied under workspace-write mode]");
    expect(text).toContain(sandboxDenialText("workspace-write"));
    expect(result.isError).toBe(true);
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: true,
      enforcement: "full",
      failure: null,
    });
  });

  it("leaves a full-access command unwrapped and needs no backend for it", async () => {
    const result = await run(
      { policy: { mode: "full-access", approval: "never" }, backends: refusingBackends() },
      { command: "echo full", description: "greet" },
      session("full"),
    );

    expect(textOf(result)).toContain("full");
    expect(result.structuredContent?.sandbox).toEqual({
      mode: "full-access",
      denied: false,
      enforcement: "none",
      failure: null,
    });
  });

  it("keeps a handed-off job running in the mode the call started under", async () => {
    const sessionId = session("handover");

    const handed = await run(
      { policy: WORKSPACE_WRITE, backends: backendsOf(wrappingBackend([])) },
      { command: "sleep 0.4; echo done", timeout: 0.1, description: "slow" },
      sessionId,
    );
    const jobId = /job-\d+/.exec(textOf(handed))?.[0];
    const job = getBackgroundShellJobs()
      .list(sessionId)
      .find((candidate) => candidate.id === jobId);

    expect(job?.sandbox?.mode).toBe("workspace-write");
    expect(job?.sandbox?.writableRoots.kind).toBe("within");

    const finished = await waitCommandTool.execute!(
      "call",
      { job_id: jobId, timeout: 5 },
      undefined,
      undefined,
      toolContext(sessionId),
    );

    expect(JSON.stringify(finished.content)).toContain("done");
    expect((finished as TextResult).structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: false,
      enforcement: "full",
      failure: null,
    });
  });

  it("reports a handed-off job's sandbox denial when wait_command reads it", async () => {
    const sessionId = session("handover-denied");

    const handed = await run(
      {
        policy: WORKSPACE_WRITE,
        backends: backendsOf(
          fakingBackend("bwrap", "sleep 0.3; echo 'touch: /etc/x: Read-only file system' 1>&2; exit 1"),
        ),
      },
      { command: "touch /etc/x", timeout: 0.1, description: "touch outside the project" },
      sessionId,
    );
    const jobId = /job-\d+/.exec(textOf(handed))?.[0];

    const finished = await waitCommandTool.execute!(
      "call",
      { job_id: jobId, timeout: 5 },
      undefined,
      undefined,
      toolContext(sessionId),
    );

    expect(textOf(finished)).toContain("[sandbox: file access denied under workspace-write mode]");
    expect(textOf(finished)).toContain(sandboxDenialText("workspace-write"));
    expect((finished as TextResult).isError).toBe(true);
    expect((finished as TextResult).structuredContent?.sandbox).toEqual({
      mode: "workspace-write",
      denied: true,
      enforcement: "full",
      failure: null,
    });
  });

  it("names the sandbox mode of every job in the list", async () => {
    const sessionId = session("handover-list");

    await run(
      { policy: WORKSPACE_WRITE, backends: backendsOf(fakingBackend("bwrap", "sleep 0.5")) },
      { command: "sleep 0.5", timeout: 0.1, description: "slow" },
      sessionId,
    );
    await run(
      { policy: { mode: "full-access", approval: "ask" }, backends: refusingBackends() },
      { command: "sleep 0.5", timeout: 0.1, description: "slow" },
      sessionId,
    );

    const listed = await waitCommandTool.execute!("call", {}, undefined, undefined, toolContext(sessionId));

    expect(textOf(listed)).toMatch(/- job-1 {2}running {2}\d+s {2}workspace-write {2}sleep 0\.5/);
    expect(textOf(listed)).toMatch(/- job-2 {2}running {2}\d+s {2}full-access {2}sleep 0\.5/);
    expect((listed as TextResult).structuredContent).toEqual({
      jobs: [
        { jobId: "job-1", sandbox: { mode: "workspace-write", denied: false, enforcement: "full", failure: null } },
        { jobId: "job-2", sandbox: { mode: "full-access", denied: false, enforcement: "none", failure: null } },
      ],
    });
  });

  it("reports the mode a handed-off full-access job runs under", async () => {
    const sessionId = session("handover-full");

    const handed = await run(
      { policy: { mode: "full-access", approval: "ask" }, backends: refusingBackends() },
      { command: "sleep 0.4; echo done", timeout: 0.1, description: "slow" },
      sessionId,
    );
    const jobId = /job-\d+/.exec(textOf(handed))?.[0];

    const finished = await waitCommandTool.execute!(
      "call",
      { job_id: jobId, timeout: 5 },
      undefined,
      undefined,
      toolContext(sessionId),
    );

    expect((finished as TextResult).structuredContent?.sandbox).toEqual({
      mode: "full-access",
      denied: false,
      enforcement: "none",
      failure: null,
    });
  });
});
