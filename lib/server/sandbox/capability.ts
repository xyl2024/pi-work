import type { SandboxCapability } from "../../shared/sandbox-capability";
import { getSandboxBackends, type SandboxBackends } from "./backend";

export async function resolveSandboxCapability(
  backends: SandboxBackends = getSandboxBackends(),
): Promise<SandboxCapability> {
  const resolved = await backends.resolve();
  if (resolved.kind === "none") {
    return { backend: null, enforcement: "none", detail: resolved.reason };
  }
  return {
    backend: resolved.backend.name,
    enforcement: resolved.backend.enforcement ?? "full",
    detail: null,
  };
}
