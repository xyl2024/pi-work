import { execSync } from "child_process";
import type { DiscoverProblem } from "@/lib/shared/models-discover";

const COMMAND_TIMEOUT_MS = 10_000;

export type ConfigValueResolution = { ok: true; value: string } | { ok: false; problem: DiscoverProblem };

const ENV_REFERENCE = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/gu;

function resolveTemplate(raw: string, env: Record<string, string | undefined>): ConfigValueResolution {
  let missing: string | null = null;
  const value = raw.replace(ENV_REFERENCE, (_match, braced: string | undefined, bare: string | undefined) => {
    const name = braced ?? bare ?? "";
    const resolved = env[name];
    if (resolved === undefined) {
      missing ??= name;
      return "";
    }
    return resolved;
  });
  if (missing !== null) return { ok: false, problem: { code: "missingEnvVar", params: { name: missing } } };
  return { ok: true, value };
}

function runCommand(command: string): ConfigValueResolution {
  try {
    const output = execSync(command, {
      encoding: "utf8",
      timeout: COMMAND_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!output) return { ok: false, problem: { code: "commandEmpty" } };
    return { ok: true, value: output };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return { ok: false, problem: { code: "commandFailed", params: { reason } } };
  }
}

export function resolveConfigValue(
  raw: string,
  env: Record<string, string | undefined> = process.env,
): ConfigValueResolution {
  const trimmed = raw.trim();
  if (trimmed.startsWith("!")) return runCommand(trimmed.slice(1));
  return resolveTemplate(raw, env);
}
