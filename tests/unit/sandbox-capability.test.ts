import { describe, expect, it } from "vitest";
import { resolveSandboxPolicy } from "@/lib/server/sandbox/policy";
import {
  confineCommand,
  createSandboxBackends,
  type SandboxBackend,
  type SandboxBackends,
  type ShellArgv,
} from "@/lib/server/sandbox/backend";
import { resolveSandboxCapability } from "@/lib/server/sandbox/capability";
import { applySandboxReport, sandboxRefusalReport } from "@/lib/server/sandbox/outcome";

const SHELL: ShellArgv = { command: "/bin/bash", args: ["-c", "echo hi"] };

function fakeBackend(overrides: Partial<SandboxBackend> = {}): SandboxBackend {
  return {
    name: "fake",
    enforcement: "full",
    async confine(argv) {
      return { command: "/fake/launcher", args: ["--", argv.command, ...argv.args], enforcement: "full" };
    },
    ...overrides,
  };
}

function backendsOf(backend: SandboxBackend | null, reason = "nothing installed here"): SandboxBackends {
  return { resolve: async () => (backend ? { kind: "backend", backend } : { kind: "none", reason }) };
}

describe("sandbox capability", () => {
  it("names the backend this platform would actually use", async () => {
    const backends = createSandboxBackends({
      platform: "linux",
      findExecutable: (name) => (name === "bwrap" ? "/usr/bin/bwrap" : null),
    });

    expect(await resolveSandboxCapability(backends)).toEqual({
      backend: "bwrap",
      enforcement: "full",
      detail: null,
    });
  });

  it("carries the probe reason when the platform has no backend", async () => {
    const backends = createSandboxBackends({ platform: "win32", findExecutable: () => "/wherever" });

    expect(await resolveSandboxCapability(backends)).toEqual({
      backend: null,
      enforcement: "none",
      detail: "no sandbox backend for win32",
    });
  });

  it("reports a partial backend as partial", async () => {
    const backends = backendsOf(fakeBackend({ name: "acl", enforcement: "partial" }));

    expect(await resolveSandboxCapability(backends)).toEqual({
      backend: "acl",
      enforcement: "partial",
      detail: null,
    });
  });

  it("quotes one probe result to the user and to the model", async () => {
    const backends = createSandboxBackends({ platform: "linux", findExecutable: () => null });
    const capability = await resolveSandboxCapability(backends);
    const policy = resolveSandboxPolicy({ mode: "read-only", approval: "ask" }, "/tmp");

    const refusal = await confineCommand(SHELL, policy, backends);
    if (refusal.kind === "confined") throw new Error("expected the command to be refused");
    const result = applySandboxReport(
      { content: [{ type: "text", text: "" }] },
      sandboxRefusalReport("read-only", refusal),
    );

    expect(capability.detail).toBe(refusal.reason);
    expect(result.content[0].text).toContain(capability.detail ?? "");
  });
});
