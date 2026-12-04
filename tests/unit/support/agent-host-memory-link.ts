import { createAgentHostLink, type AgentHostDuplex, type AgentHostLink } from "@/lib/server/agent-host/link";

class MemoryEndpoint {
  private readonly dataListeners = new Set<(chunk: string) => void>();
  private readonly closeListeners = new Set<() => void>();
  private open = true;
  peer: MemoryEndpoint | null = null;

  duplex(): AgentHostDuplex {
    return {
      write: (chunk) => {
        if (!this.open) return;
        this.peer?.receive(chunk);
      },
      onData: (listener) => {
        this.dataListeners.add(listener);
        return () => {
          this.dataListeners.delete(listener);
        };
      },
      onClose: (listener) => {
        this.closeListeners.add(listener);
        return () => {
          this.closeListeners.delete(listener);
        };
      },
      close: () => {
        this.close();
      },
    };
  }

  receive(chunk: string): void {
    for (const listener of [...this.dataListeners]) listener(chunk);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    for (const listener of [...this.closeListeners]) listener();
  }
}

export interface AgentHostLinkPair {
  mother: AgentHostLink;
  host: AgentHostLink;
  close(): void;
}

export function createMemoryLinkPair(): AgentHostLinkPair {
  const motherEndpoint = new MemoryEndpoint();
  const hostEndpoint = new MemoryEndpoint();
  motherEndpoint.peer = hostEndpoint;
  hostEndpoint.peer = motherEndpoint;
  const mother = createAgentHostLink(motherEndpoint.duplex());
  const host = createAgentHostLink(hostEndpoint.duplex());
  return {
    mother,
    host,
    close() {
      motherEndpoint.close();
      hostEndpoint.close();
    },
  };
}
