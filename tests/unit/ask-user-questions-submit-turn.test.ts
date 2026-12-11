// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAgentSession } from "@/hooks/useAgentSession/hook";
import type { UseAgentSessionResult } from "@/hooks/useAgentSession/types";
import type { SessionInfo } from "@/lib/shared/types";

const transport = vi.hoisted(() => ({
  ensureEventsConnected: vi.fn(async (sid: string) => {
    void sid;
  }),
  log: [] as string[],
}));

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("@/hooks/useI18n", () => ({ useI18n: () => ({ t: (s: string) => s, locale: "zh" }) }));
vi.mock("@/hooks/useAgentSession/transport", () => ({
  useAgentSessionTransport: () => ({
    closeEvents: () => {},
    connectEvents: () => {},
    ensureEventsConnected: async (sid: string) => {
      transport.log.push("connect");
      await transport.ensureEventsConnected(sid);
    },
  }),
}));

const session: SessionInfo = {
  id: "s1",
  path: "",
  cwd: "/w",
  name: "s1",
  created: "2026-01-01T00:00:00.000Z",
  modified: "2026-01-01T00:00:00.000Z",
  messageCount: 0,
  running: false,
  firstMessage: "",
};

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  root = undefined;
  transport.log.length = 0;
  transport.ensureEventsConnected.mockClear();
  vi.unstubAllGlobals();
});

function stubFetch({ failCommand = false }: { failCommand?: boolean } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/models") return Response.json({ models: {} });
      if (url.startsWith("/api/cwd-tools")) return Response.json({ selection: "all" });
      if (url === "/api/sessions/s1") {
        return Response.json({
          sessionId: "s1",
          leafId: null,
          context: { messages: [], entryIds: [], model: null },
        });
      }
      if (url === "/api/sessions/s1/context") return Response.json({ context: { messages: [], entryIds: [] } });
      if (url === "/api/agent/s1" && (init?.method ?? "GET") === "GET") {
        return Response.json({ state: {} });
      }
      if (url === "/api/agent/s1" && init?.method === "POST") {
        transport.log.push("command");
        if (failCommand) throw new Error("network down");
        return Response.json({ ok: true });
      }
      throw new Error(`Unexpected request: ${url} ${init?.method ?? "GET"}`);
    }),
  );
}

async function mountHook() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let current: UseAgentSessionResult | undefined;
  function Harness() {
    const result = useAgentSession({ session, newSessionCwd: null, isActive: true });
    useLayoutEffect(() => {
      current = result;
    }, [result]);
    return null;
  }
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(Harness)));
  return () => current;
}

describe("answering a question card starts the turn", () => {
  it("connects to session events before the answer reaches the server", async () => {
    stubFetch();
    const result = await mountHook();

    await act(async () => {
      await result()!.handleAskUserQuestionsSubmit("call-1", [
        { questionIndex: 0, selectedLabels: ["A"], otherText: null },
      ]);
    });

    expect(transport.ensureEventsConnected).toHaveBeenCalledWith("s1");
    expect(transport.log).toEqual(["connect", "command"]);
  });

  it("reports the session as running while the answer turn starts", async () => {
    stubFetch();
    const result = await mountHook();

    await act(async () => {
      await result()!.handleAskUserQuestionsSubmit("call-1", [
        { questionIndex: 0, selectedLabels: ["A"], otherText: null },
      ]);
    });

    expect(result()!.agentRunning).toBe(true);
  });

  it("stops reporting the session as running when the answer cannot be sent", async () => {
    stubFetch({ failCommand: true });
    const result = await mountHook();

    await act(async () => {
      await expect(
        result()!.handleAskUserQuestionsSubmit("call-1", [
          { questionIndex: 0, selectedLabels: ["A"], otherText: null },
        ]),
      ).rejects.toThrow();
    });

    expect(result()!.agentRunning).toBe(false);
  });
});
