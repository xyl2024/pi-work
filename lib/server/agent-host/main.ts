import { hostProtocolOut } from "./install-stdout-guard";
import {
  createAgentHost,
  resolveAgentHostIdleExitMs,
  type AgentHostOpenedSession,
  type AgentHostStopReason,
} from "./host";
import { getAgentHostActivityRegistry, registerDefaultAgentHostActivitySources } from "./activity";
import { createAgentHostLink, type AgentHostDuplex } from "./link";
import { bindMotherLink } from "./action-client";
import { prepareAgentHostAuditDatabases } from "./audit-databases";
import { declineSchemaOwnership } from "../schema-ownership";
import { delegateSessionIdleToHost } from "../session-idle-ownership";
import { startRpcSession, type StartRpcSessionOptions } from "../rpc-manager";
import { listDeclarableTools } from "../tool-catalog";
import { createLogger } from "../logger";
import type { AgentHostOpenSessionRequest } from "../../shared/agent-host-protocol";

const log = createLogger("agent-host-main");

declineSchemaOwnership();
delegateSessionIdleToHost();

let auditDatabasesReady = false;

function ensureAuditDatabases(): void {
  if (auditDatabasesReady) return;
  auditDatabasesReady = true;
  prepareAgentHostAuditDatabases();
}

const duplex: AgentHostDuplex = {
  write(chunk) {
    hostProtocolOut.writeProtocol(chunk);
  },
  onData(listener) {
    const handler = (chunk: Buffer): void => listener(chunk);
    process.stdin.on("data", handler);
    return () => {
      process.stdin.off("data", handler);
    };
  },
  onClose(listener) {
    const handler = (): void => listener();
    process.stdin.once("end", handler);
    process.stdin.once("close", handler);
    return () => {
      process.stdin.off("end", handler);
      process.stdin.off("close", handler);
    };
  },
  close() {
    process.stdin.pause();
  },
};

const link = createAgentHostLink(duplex);

bindMotherLink(link);

function openSession(request: AgentHostOpenSessionRequest): Promise<AgentHostOpenedSession> {
  ensureAuditDatabases();
  return startRpcSession(
    request.sessionId,
    request.sessionFile ?? "",
    request.cwd,
    request.toolNames,
    request.source ?? "user",
    (request.options ?? {}) as StartRpcSessionOptions,
  ).then((started) => ({ runtime: started.session, realSessionId: started.realSessionId }));
}

const releaseActivitySources = registerDefaultAgentHostActivitySources(getAgentHostActivityRegistry());

function shutdown(reason: AgentHostStopReason): void {
  log.info("agent host stopping", { reason });
  releaseActivitySources();
  link.close();
  hostProtocolOut.writeProtocol("", () => process.exit(0));
}

link.send({ type: "host_status", status: "ready", at: Date.now() });
log.info("agent host ready", { idleExitMs: resolveAgentHostIdleExitMs() });

const host = createAgentHost({
  link,
  idleExitMs: resolveAgentHostIdleExitMs(),
  openSession,
  toolCatalog: (input) => listDeclarableTools(input),
  onStop: shutdown,
});

link.onFrame((frame) => {
  switch (frame.type) {
    case "command":
      host.handleCommand(frame);
      return;
    case "global_status":
    case "host_status":
    case "response":
    case "event":
      return;
    default: {
      const exhaustive: never = frame;
      return exhaustive;
    }
  }
});

link.onClose(() => {
  host.stop("shutdown");
});

process.stdin.resume();
process.on("SIGTERM", () => host.stop("shutdown"));
process.on("SIGINT", () => host.stop("shutdown"));
