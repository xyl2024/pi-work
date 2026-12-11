import { describe, expect, it } from "vitest";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import {
  confineCommand,
  createSandboxBackends,
  type SandboxBackend,
  type SandboxBackends,
  type ShellArgv,
} from "@/lib/server/sandbox/backend";

const SHELL: ShellArgv = { command: "/bin/bash", args: ["-c", "echo hi"] };

function fakeBackend(overrides: Partial<SandboxBackend> = {}): SandboxBackend {
  return {
    name: "fake",
    async confine(argv) {
      return { command: "/fake/launcher", args: ["--", argv.command, ...argv.args], enforcement: "full" };
    },
    ...overrides,
  };
}

function backendsOf(backend: SandboxBackend | null, reason = "nothing installed here"): SandboxBackends {
  return { resolve: async () => (backend ? { kind: "backend", backend } : { kind: "none", reason }) };
}

function noProbing(): SandboxBackends {
  return {
    resolve: async () => {
      throw new Error("a backend must not be probed");
    },
  };
}

describe("sandbox platform dispatch", () => {
  it("picks bubblewrap on Linux when it is on PATH", async () => {
    const backends = createSandboxBackends({
      platform: "linux",
      findExecutable: (name) => (name === "bwrap" ? "/usr/bin/bwrap" : null),
    });

    const resolved = await backends.resolve();

    expect(resolved.kind).toBe("backend");
    expect(resolved.kind === "backend" && resolved.backend.name).toBe("bwrap");
  });

  it("has no backend on Linux without bubblewrap instead of falling back to the bare shell", async () => {
    const progress: string[] = [];

    await createSandboxBackends({ platform: "linux", findExecutable: () => null })
      .resolve()
      .then((resolved) => {
        if (resolved.kind === "backend") progress.push(resolved.backend.name);
        else progress.push(`none:${resolved.reason}`);
      });

    expect(progress).toEqual(["none:bubblewrap (bwrap) was not found on PATH"]);
  });

  it("picks seatbelt on macOS", async () => {
    const resolved = await createSandboxBackends({
      platform: "darwin",
      findExecutable: (name) => (name === "sandbox-exec" ? "/usr/bin/sandbox-exec" : null),
    }).resolve();

    expect(resolved.kind === "backend" && resolved.backend.name).toBe("seatbelt");
  });

  it("has no backend on Windows in this release", async () => {
    const resolved = await createSandboxBackends({ platform: "win32", findExecutable: () => "/wherever" }).resolve();

    expect(resolved).toEqual({ kind: "none", reason: "no sandbox backend for win32" });
  });

  it("asks the platform only once for the same registry", async () => {
    let probes = 0;
    const backends = createSandboxBackends({
      platform: "linux",
      findExecutable: () => {
        probes += 1;
        return "/usr/bin/bwrap";
      },
    });

    await backends.resolve();
    await backends.resolve();

    expect(probes).toBe(1);
  });
});

describe("confining a command", () => {
  it("runs a full-access command untouched without needing any backend", async () => {
    const policy = resolveSandboxPolicy({ mode: "full-access", approval: "never" }, "/tmp");

    const result = await confineCommand(SHELL, policy, noProbing());

    expect(result).toEqual({
      kind: "confined",
      backend: null,
      argv: { command: "/bin/bash", args: ["-c", "echo hi"], enforcement: "none" },
    });
  });

  it("refuses the command when the platform has no backend at all", async () => {
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, "/tmp");

    const result = await confineCommand(SHELL, policy, backendsOf(null, "bubblewrap (bwrap) was not found on PATH"));

    expect(result).toEqual({ kind: "no-backend", reason: "bubblewrap (bwrap) was not found on PATH" });
  });

  it("hands the argv and the resolved policy to the backend", async () => {
    const seen: Array<{ argv: ShellArgv; policy: unknown }> = [];
    const backend = fakeBackend({
      async confine(argv, policy) {
        seen.push({ argv, policy });
        return { command: "/fake/launcher", args: ["--", argv.command, ...argv.args], enforcement: "partial" };
      },
    });
    const policy = resolveSandboxPolicy({ mode: "workspace-write", approval: "ask" }, "/tmp");

    const result = await confineCommand(SHELL, policy, backendsOf(backend));

    expect(seen).toEqual([{ argv: SHELL, policy }]);
    expect(result).toEqual({
      kind: "confined",
      backend: "fake",
      argv: { command: "/fake/launcher", args: ["--", "/bin/bash", "-c", "echo hi"], enforcement: "partial" },
    });
  });

  it("reports a backend that throws as a backend failure, not as a policy decision", async () => {
    const backend = fakeBackend({
      name: "bwrap",
      async confine() {
        throw new Error("bwrap: Creating new namespace failed");
      },
    });
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, "/tmp");

    const result = await confineCommand(SHELL, policy, backendsOf(backend));

    expect(result).toEqual({
      kind: "backend-failed",
      backend: "bwrap",
      reason: "bwrap: Creating new namespace failed",
    });
  });
});
