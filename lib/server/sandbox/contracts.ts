import type { ResolvedSandboxPolicy } from "./policy";

export type SandboxEnforcement = "full" | "partial" | "none";

export interface ShellArgv {
  readonly command: string;
  readonly args: readonly string[];
}

export interface ConfinedArgv extends ShellArgv {
  readonly enforcement: SandboxEnforcement;
}

export interface SandboxBackend {
  readonly name: string;
  confine(argv: ShellArgv, policy: ResolvedSandboxPolicy): Promise<ConfinedArgv>;
}

export type SandboxBackendResolution =
  | { readonly kind: "backend"; readonly backend: SandboxBackend }
  | { readonly kind: "none"; readonly reason: string };

export interface SandboxBackends {
  resolve(): Promise<SandboxBackendResolution>;
}

export type ConfineResult =
  | { readonly kind: "confined"; readonly argv: ConfinedArgv; readonly backend: string | null }
  | { readonly kind: "no-backend"; readonly reason: string }
  | { readonly kind: "backend-failed"; readonly backend: string; readonly reason: string };
