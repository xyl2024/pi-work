import { resolveTerminalHost } from "@/lib/shared/trust-boundary";

export function currentTerminalHost(): string {
  return resolveTerminalHost({ env: process.env });
}
