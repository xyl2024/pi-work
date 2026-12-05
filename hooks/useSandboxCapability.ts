"use client";

import { usePolledJson } from "./usePolledJson";
import type { SandboxCapability } from "@/lib/shared/sandbox-capability";

export interface SandboxCapabilityResponse {
  capability: SandboxCapability;
}

export function useSandboxCapability(): SandboxCapability | null {
  const { value } = usePolledJson<SandboxCapabilityResponse>("/api/sandbox-capability", 60_000);
  return value?.capability ?? null;
}
