import { homedir } from "node:os";
import path from "node:path";

const ENV_AGENT_DIR = "PI_CODING_AGENT_DIR";

export function resolveAgentDir(env: Record<string, string | undefined> = process.env): string {
  const envDir = env[ENV_AGENT_DIR];
  if (envDir) return envDir.startsWith("~") ? path.join(homedir(), envDir.slice(1)) : envDir;
  return path.join(homedir(), ".pi", "agent");
}
