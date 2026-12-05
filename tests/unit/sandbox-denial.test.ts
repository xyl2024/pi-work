import { describe, expect, it } from "vitest";
import {
  classifySandboxStderr,
  sandboxBackendFailedMessage,
  sandboxDenialReport,
  sandboxUnavailableMessage,
} from "@/lib/server/sandbox/outcome";
import { SandboxDeniedError } from "@/lib/server/sandbox/fs";
import { SANDBOX_DENIAL_RETRY_HINT, sandboxDenialMarker, sandboxDenialText } from "@/lib/shared/sandbox-denial";

describe("sandbox stderr classification", () => {
  it("reads bubblewrap's read-only mount denial as a policy denial", () => {
    expect(classifySandboxStderr("bwrap", "bash: /etc/hosts: Read-only file system\n")).toBe("denied");
  });

  it("reads seatbelt's permission denial as a policy denial", () => {
    expect(classifySandboxStderr("seatbelt", "bash: /etc/hosts: Operation not permitted\n")).toBe("denied");
  });

  it("does not take one backend's denial signature for another's", () => {
    expect(classifySandboxStderr("bwrap", "bash: /etc/hosts: Operation not permitted\n")).toBe("none");
    expect(classifySandboxStderr("seatbelt", "bash: /etc/hosts: Read-only file system\n")).toBe("none");
  });

  it("tells a broken backend apart from a denial", () => {
    expect(classifySandboxStderr("bwrap", "bwrap: Creating new namespace failed: Operation not permitted\n")).toBe(
      "backend-failed",
    );
    expect(classifySandboxStderr("seatbelt", "sandbox-exec: profile could not be parsed\n")).toBe("backend-failed");
  });

  it("stays silent for output from a command that was not sandboxed", () => {
    expect(classifySandboxStderr(null, "ls: /root: Permission denied\n")).toBe("none");
    expect(classifySandboxStderr("bwrap", "all good\n")).toBe("none");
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
