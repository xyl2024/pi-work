import { countRunningBackgroundJobs, countUnfinishedSubagentTasks } from "../session-background-work";

export const AGENT_HOST_ACTIVITY_BACKGROUND_JOBS = "background_jobs";

export const AGENT_HOST_ACTIVITY_SUBAGENT_TASKS = "subagent_tasks";

export const AGENT_HOST_ACTIVITY_SCHEDULED_RUNS = "scheduled_runs";

export interface AgentHostActivityRegistry {
  register(source: string, count: () => number): () => void;
  snapshot(): Record<string, number>;
  activeCount(): number;
  isActive(): boolean;
}

export function createAgentHostActivityRegistry(): AgentHostActivityRegistry {
  const sources = new Map<string, () => number>();

  const snapshot = (): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const [source, count] of sources) {
      try {
        counts[source] = Math.max(0, count());
      } catch {
        counts[source] = 0;
      }
    }
    return counts;
  };

  return {
    register(source, count) {
      sources.set(source, count);
      return () => {
        if (sources.get(source) === count) sources.delete(source);
      };
    },
    snapshot,
    activeCount() {
      return Object.values(snapshot()).reduce((total, count) => total + count, 0);
    },
    isActive() {
      return this.activeCount() > 0;
    },
  };
}

export function registerDefaultAgentHostActivitySources(
  registry: AgentHostActivityRegistry,
): () => void {
  const offJobs = registry.register(AGENT_HOST_ACTIVITY_BACKGROUND_JOBS, () => countRunningBackgroundJobs());
  const offTasks = registry.register(AGENT_HOST_ACTIVITY_SUBAGENT_TASKS, () => countUnfinishedSubagentTasks());
  return () => {
    offJobs();
    offTasks();
  };
}

export function registerScheduledRunActivity(
  registry: AgentHostActivityRegistry,
  countRunningScheduledRuns: () => number,
): () => void {
  return registry.register(AGENT_HOST_ACTIVITY_SCHEDULED_RUNS, countRunningScheduledRuns);
}

declare global {
  var __piAgentHostActivity: AgentHostActivityRegistry | undefined;
}

export function getAgentHostActivityRegistry(): AgentHostActivityRegistry {
  globalThis.__piAgentHostActivity ??= createAgentHostActivityRegistry();
  return globalThis.__piAgentHostActivity;
}
