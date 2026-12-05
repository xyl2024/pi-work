import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveInteractiveShell, shellDisplayName } from "@/lib/shared/interactive-shell";

const nothingOnPath = () => null;

function onPath(...commands: string[]): (command: string) => string | null {
  const found = new Set(commands);
  return (command) => (found.has(command) ? `C:\\fake\\${command}` : null);
}

function posixOnPath(...commands: string[]): (command: string) => string | null {
  const found = new Set(commands);
  return (command) => (found.has(command) ? `/usr/bin/${command}` : null);
}

const CMD = "C:\\Windows\\System32\\cmd.exe";

describe("resolveInteractiveShell", () => {
  it("prefers pwsh.exe on Windows when it is on PATH", () => {
    const shell = resolveInteractiveShell({
      platform: "win32",
      env: { COMSPEC: CMD },
      findCommand: onPath("pwsh.exe", "powershell.exe"),
    });

    expect(shell).toBe("C:\\fake\\pwsh.exe");
  });

  it("falls back to powershell.exe when pwsh is missing", () => {
    const shell = resolveInteractiveShell({
      platform: "win32",
      env: { COMSPEC: CMD },
      findCommand: onPath("powershell.exe"),
    });

    expect(shell).toBe("C:\\fake\\powershell.exe");
  });

  it("falls back to COMSPEC when neither PowerShell is on PATH", () => {
    const shell = resolveInteractiveShell({
      platform: "win32",
      env: { COMSPEC: CMD },
      findCommand: nothingOnPath,
    });

    expect(shell).toBe(CMD);
  });

  it("uses cmd.exe only when COMSPEC is missing as well", () => {
    const shell = resolveInteractiveShell({
      platform: "win32",
      env: {},
      findCommand: nothingOnPath,
    });

    expect(shell).toBe("cmd.exe");
  });

  it("prefers zsh on Linux", () => {
    const shell = resolveInteractiveShell({
      platform: "linux",
      env: { SHELL: "/usr/bin/bash" },
      findCommand: posixOnPath("zsh", "fish", "bash", "sh"),
    });

    expect(shell).toBe("/usr/bin/zsh");
  });

  it("takes fish when zsh is missing", () => {
    const shell = resolveInteractiveShell({
      platform: "linux",
      env: {},
      findCommand: posixOnPath("fish", "bash", "sh"),
    });

    expect(shell).toBe("/usr/bin/fish");
  });

  it("takes bash when neither zsh nor fish is on PATH", () => {
    const shell = resolveInteractiveShell({
      platform: "linux",
      env: {},
      findCommand: posixOnPath("bash", "sh"),
    });

    expect(shell).toBe("/usr/bin/bash");
  });

  it("takes sh when it is the only shell on PATH", () => {
    const shell = resolveInteractiveShell({
      platform: "linux",
      env: {},
      findCommand: posixOnPath("sh"),
    });

    expect(shell).toBe("/usr/bin/sh");
  });

  it("falls back to SHELL when nothing is on PATH", () => {
    const shell = resolveInteractiveShell({
      platform: "linux",
      env: { SHELL: "/usr/bin/fish" },
      findCommand: nothingOnPath,
    });

    expect(shell).toBe("/usr/bin/fish");
  });

  it("falls back to sh when SHELL is unset and PATH is empty", () => {
    const shell = resolveInteractiveShell({ platform: "linux", env: {}, findCommand: nothingOnPath });

    expect(shell).toBe("sh");
  });
});

describe("shellDisplayName", () => {
  it("keeps a bare command name", () => {
    expect(shellDisplayName("bash")).toBe("bash");
  });

  it("takes the last segment of a POSIX path", () => {
    expect(shellDisplayName("/usr/bin/fish")).toBe("fish");
  });

  it("takes the last segment of a Windows path", () => {
    expect(
      shellDisplayName("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"),
    ).toBe("powershell.exe");
  });
});

describe("interactive shell decision has one implementation", () => {
  const consumers = ["lib/server/terminal/server.ts"];

  it.each(["app/api/status-bar/route.ts", "lib/server/open-management/h5-status-bar.ts"])(
    "%s reads the status bar helper",
    (file) => {
      const source = readFileSync(join(process.cwd(), file), "utf8");

      expect(source).toContain("@/lib/server/status-bar");
    },
  );

  it.each(consumers)("%s reads the shared module", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");

    expect(source).toContain("@/lib/server/interactive-shell");
  });

  it.each([...consumers, "lib/server/status-bar.ts"])("%s keeps no local copy of the shell fallback", (file) => {
    const source = readFileSync(join(process.cwd(), file), "utf8");

    expect(source).not.toContain("COMSPEC");
  });
});
