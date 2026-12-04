import {
  createAgentHostFrameSplitter,
  decodeAgentHostFrame,
  encodeAgentHostFrame,
  type AgentHostDecodeFailure,
  type AgentHostFrame,
} from "../../shared/agent-host-protocol";
import { createLogger } from "../logger";

const log = createLogger("agent-host-link");

export interface AgentHostDuplex {
  write(chunk: string): void;
  onData(listener: (chunk: string | Uint8Array) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

export interface AgentHostBadFrame {
  reason: AgentHostDecodeFailure;
  detail: string;
}

export interface AgentHostLink {
  send(frame: AgentHostFrame): void;
  onFrame(listener: (frame: AgentHostFrame) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
  readonly isOpen: boolean;
  readonly droppedFrames: number;
}

export function createAgentHostLink(duplex: AgentHostDuplex, onBadFrame?: (bad: AgentHostBadFrame) => void): AgentHostLink {
  const frameListeners = new Set<(frame: AgentHostFrame) => void>();
  const closeListeners = new Set<() => void>();
  const decoder = new TextDecoder();
  let open = true;
  let droppedFrames = 0;

  const reportBadFrame = (bad: AgentHostBadFrame): void => {
    droppedFrames += 1;
    if (onBadFrame) {
      try {
        onBadFrame(bad);
        return;
      } catch {
      }
    }
    log.warn("dropped an unreadable agent host frame", { reason: bad.reason, detail: bad.detail });
  };

  const splitter = createAgentHostFrameSplitter((raw) => {
    const decoded = decodeAgentHostFrame(raw);
    if (!decoded.ok) {
      reportBadFrame({ reason: decoded.reason, detail: decoded.detail });
      return;
    }
    for (const listener of [...frameListeners]) {
      try {
        listener(decoded.frame);
      } catch (error) {
        log.warn("agent host frame listener failed", { error: String(error) });
      }
    }
  });

  const detachData = duplex.onData((chunk) => {
    splitter.push(typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true }));
  });

  const detachClose = duplex.onClose(() => {
    if (!open) return;
    open = false;
    splitter.flush();
    detachData();
    detachClose();
    for (const listener of [...closeListeners]) {
      try {
        listener();
      } catch (error) {
        log.warn("agent host close listener failed", { error: String(error) });
      }
    }
    closeListeners.clear();
  });

  return {
    send(frame: AgentHostFrame): void {
      if (!open) return;
      duplex.write(`${encodeAgentHostFrame(frame)}\n`);
    },
    onFrame(listener) {
      frameListeners.add(listener);
      return () => {
        frameListeners.delete(listener);
      };
    },
    onClose(listener) {
      if (!open) {
        listener();
        return () => {};
      }
      closeListeners.add(listener);
      return () => {
        closeListeners.delete(listener);
      };
    },
    close() {
      if (!open) return;
      open = false;
      detachData();
      detachClose();
      duplex.close();
      closeListeners.clear();
      frameListeners.clear();
    },
    get isOpen() {
      return open;
    },
    get droppedFrames() {
      return droppedFrames;
    },
  };
}
