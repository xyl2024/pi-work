import { describe, expect, it } from "vitest";
import {
  classifySandboxStderr,
  sandboxBackendFailedMessage,
  sandboxDenialReport,
  sandboxUnavailableMessage,
  withSandboxNotice,
} from "@/lib/server/sandbox/outcome";
import { SandboxDeniedError } from "@/lib/server/sandbox/fs";
import { resolveSandboxPolicy, type ResolvedSandboxPolicy } from "@/lib/server/sandbox/policy";
import { SANDBOX_DENIAL_RETRY_HINT, sandboxDenialMarker, sandboxDenialText } from "@/lib/shared/sandbox-denial";

const PROJECT = "/Users/me/project";
const WORKSPACE_WRITE: ResolvedSandboxPolicy = resolveSandboxPolicy(
  { mode: "workspace-write", approval: "ask" },
  PROJECT,
);
const READ_ONLY: ResolvedSandboxPolicy = resolveSandboxPolicy(
  { mode: "read-only", approval: "ask" },
  PROJECT,
);

function verdict(backend: string | null, stderrTail: string, policy: ResolvedSandboxPolicy = WORKSPACE_WRITE) {
  return classifySandboxStderr(backend, stderrTail, policy);
}

describe("sandbox stderr classification", () => {
  it("reads bubblewrap's read-only mount denial as a policy denial", () => {
    expect(verdict("bwrap", "bash: /etc/hosts: Read-only file system\n")).toBe("denied");
    expect(verdict("bwrap", "touch: cannot touch '/etc/pi': Read-only file system\n")).toBe("denied");
  });

  it("reads seatbelt's refusal to write outside the writable roots as a policy denial", () => {
    expect(verdict("seatbelt", "bash: /etc/hosts: Operation not permitted\n")).toBe("denied");
    expect(verdict("seatbelt", "bash: line 1: /opt/generated/app.conf: Operation not permitted\n")).toBe("denied");
    expect(verdict("seatbelt", "touch: /etc/pi: Operation not permitted\n", READ_ONLY)).toBe("denied");
  });

  it("does not read a plain permission error as a seatbelt denial", () => {
    expect(verdict("seatbelt", "chmod: changing permissions of '/Users/me/project/tool.sh': Operation not permitted\n"))
      .toBe("none");
    expect(verdict("seatbelt", "bash: fork: retry: Operation not permitted\n")).toBe("none");
    expect(verdict("seatbelt", "git: 'push' is not a git command. See 'git --help'.\n")).toBe("none");
  });

  it("does not take one backend's denial signature for another's", () => {
    expect(verdict("bwrap", "bash: /etc/hosts: Operation not permitted\n")).toBe("none");
    expect(verdict("seatbelt", "bash: /etc/hosts: Read-only file system\n")).toBe("none");
  });

  it("tells a broken backend apart from a denial", () => {
    expect(verdict("bwrap", "bwrap: Creating new namespace failed: Operation not permitted\n")).toBe(
      "backend-failed",
    );
    expect(verdict("seatbelt", "sandbox-exec: execvp() of '/bin/bash' failed: No such file or directory\n")).toBe(
      "backend-failed",
    );
  });

  it("stays silent for output from a command that was not sandboxed", () => {
    expect(verdict(null, "ls: /root: Permission denied\n")).toBe("none");
    expect(verdict("bwrap", "all good\n")).toBe("none");
  });
});

describe("model-facing sandbox text", () => {
  it("says how to get past a denial once, with the marker naming this call's mode", () => {
    const text = sandboxDenialText("workspace-write");

    expect(text.startsWith("[sandbox: file access denied under workspace-write mode]")).toBe(true);
    expect(text).toContain("wider sandbox mode");
    expect(text).toContain("justification");
    expect(sandboxDenialText("read-only")).toContain("denied under read-only mode");
  });

  it("keeps one denial text for both the shell and the file tools", () => {
    const shellNote = sandboxDenialReport({ mode: "workspace-write", enforcement: "full" }).note;
    const fileMessage = new SandboxDeniedError("workspace-write", "/etc/hosts").message;

    expect(shellNote).toBe(sandboxDenialText("workspace-write"));
    expect(fileMessage.startsWith(sandboxDenialText("workspace-write"))).toBe(true);
    expect(sandboxDenialMarker("workspace-write")).toBe(
      "[sandbox: file access denied under workspace-write mode]",
    );
    expect(sandboxDenialText("read-only")).toBe(
      `${sandboxDenialMarker("read-only")} ${SANDBOX_DENIAL_RETRY_HINT}`,
    );
  });

  it("refuses the command outright when the platform has no backend", () => {
    const message = sandboxUnavailableMessage("bubblewrap (bwrap) was not found on PATH");

    expect(message.startsWith("[sandbox: unavailable]")).toBe(true);
    expect(message).toContain("bubblewrap (bwrap) was not found on PATH");
    expect(message).toContain("was not executed");
  });

  it("tells the model a broken backend is not a reason to change the command", () => {
    const message = sandboxBackendFailedMessage("bwrap", "Creating new namespace failed");

    expect(message.startsWith("[sandbox: backend failed]")).toBe(true);
    expect(message).toContain("bwrap");
    expect(message).toContain("Creating new namespace failed");
    expect(message).toContain("was not executed");
    expect(message).toMatch(/do not change the command/i);
  });
});

describe("adding the session-switch notice to a tool result", () => {
  const IMAGE = { type: "image", data: "AAAA", mimeType: "image/png" };
  const NOTICE = "Sandbox mode for this session is now full-access.";

  it("keeps every part the tool returned and appends the notice", () => {
    const noticed = withSandboxNotice(
      { content: [{ type: "text", text: "here is the screenshot" }, IMAGE], isError: false },
      NOTICE,
    );

    expect(noticed.content).toEqual([
      { type: "text", text: "here is the screenshot" },
      IMAGE,
      { type: "text", text: NOTICE },
    ]);
  });

  it("leaves the result alone when the call has no notice to add", () => {
    const result = { content: [IMAGE] };

    expect(withSandboxNotice(result, null)).toBe(result);
  });
});
