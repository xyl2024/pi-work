import type { ConfinedArgv, SandboxBackend, ShellArgv } from "./contracts";
import type { ResolvedSandboxPolicy } from "./policy";

const DEVICE_WRITES = '(allow file-write-data (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr"))';

function quoted(path: string): string {
  return JSON.stringify(path);
}

export function seatbeltProfile(policy: ResolvedSandboxPolicy): string {
  const writable = policy.writableRoots.kind === "within" ? policy.writableRoots.roots : [];
  const lines = ["(version 1)", "(allow default)", "(deny file-write*)"];
  if (writable.length > 0) {
    lines.push(`(allow file-write* ${writable.map((root) => `(subpath ${quoted(root)})`).join(" ")})`);
  }
  lines.push(DEVICE_WRITES);
  return lines.join("\n");
}

export function seatbeltArgv(executable: string, argv: ShellArgv, policy: ResolvedSandboxPolicy): ConfinedArgv {
  return {
    command: executable,
    args: ["-p", seatbeltProfile(policy), argv.command, ...argv.args],
    enforcement: "full",
  };
}

export function seatbeltBackend(executable: string): SandboxBackend {
  return {
    name: "seatbelt",
    async confine(argv, policy) {
      return seatbeltArgv(executable, argv, policy);
    },
  };
}
