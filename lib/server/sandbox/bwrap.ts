import type { ConfinedArgv, SandboxBackend, ShellArgv } from "./contracts";
import type { ResolvedSandboxPolicy } from "./policy";

const READ_ONLY_ROOT = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc"];
const NAMESPACES = ["--unshare-pid", "--unshare-user-try", "--die-with-parent"];

export function bwrapArgv(executable: string, argv: ShellArgv, policy: ResolvedSandboxPolicy): ConfinedArgv {
  const writable = policy.writableRoots.kind === "within" ? policy.writableRoots.roots : [];
  const binds = writable.flatMap((root) => ["--bind", root, root]);
  return {
    command: executable,
    args: [...READ_ONLY_ROOT, ...binds, ...NAMESPACES, "--", argv.command, ...argv.args],
    enforcement: "full",
  };
}

export function bwrapBackend(executable: string): SandboxBackend {
  return {
    name: "bwrap",
    async confine(argv, policy) {
      return bwrapArgv(executable, argv, policy);
    },
  };
}
