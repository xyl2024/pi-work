export type AgentRuntimeMode = "in-process" | "host";

export function resolveAgentRuntimeMode(
  env: Record<string, string | undefined> = process.env,
): AgentRuntimeMode {
  return env.PI_WORK_AGENT_IN_PROCESS === "1" ? "in-process" : "host";
}
