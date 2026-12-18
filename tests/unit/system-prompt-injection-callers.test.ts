import { describe, expect, it } from "vitest";
import { createAgentHost } from "@/lib/server/agent-host/host";
import { createAgentHostRuntime, type AgentHostSessionRuntime } from "@/lib/server/agent-host/runtime";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { registerSessionRuntime, unregisterSessionRuntime } from "@/lib/server/session-registry";
import type { SessionRuntime } from "@/lib/shared/session-runtime";
import type { PromptInjectionEntry } from "@/lib/shared/system-prompt-injections";
import { promptInjectionAction, type PromptInjectionActionTarget } from "@/lib/server/system-prompt/injection-actions";
import {
  registerAgentLoopPromptInjectionHooks,
  type PromptInjectionHookName,
} from "@/lib/server/system-prompt/injection-hooks";
import { promptInjectionsToRender } from "@/lib/server/system-prompt/injections";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { createMemoryLinkPair } from "./support/agent-host-memory-link";
import { createFakeAgentSession, type FakeAgentSession } from "./support/fake-agent-session";
import { createSandbox } from "./sandbox";
import { sandboxPolicyIn } from "./system-prompt-context";

function systemHead() {
  return {
    role: "system",
    content: "",
    toolsAdded: [{ name: "read", description: "Read", parameters: { type: "object", properties: {}, required: [] } }],
    timestamp: 10,
  };
}

function nextRequest(injections: readonly PromptInjectionEntry[]) {
  const rendered = renderRequestSystemPrompt(
    { channel: "default" },
    {
      cwd: "/work/project",
      toolNames: ["read"],
      skills: [],
      contextFiles: [],
      sandboxPolicy: sandboxPolicyIn("read-only"),
      memoryBlock: null,
      visualReplies: false,
      language: "en",
      piDocsEnabled: true,
      appendBase: [],
      injections: promptInjectionsToRender(injections),
    },
  );
  const projected = projectSystemPromptMessages(
    [systemHead(), { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 20 }],
    rendered.text,
  );
  return { rendered, projected, system: String((projected[0] as { content?: unknown } | undefined)?.content ?? "") };
}

function plainWrapper(id: string, source: "user" | "scheduled" = "user") {
  const fake = createFakeAgentSession({ sessionId: id });
  const wrapper = new AgentSessionWrapper(fake.inner, source, "/work/project", undefined, {
    background: source === "scheduled",
  });
  wrapper.start();
  return { fake, wrapper };
}

interface Hosted {
  fake: FakeAgentSession;
  wrapper: AgentSessionWrapper;
  runtime: AgentHostSessionRuntime;
}

async function hostedSession(sessionId: string, source: "user" | "scheduled" = "user"): Promise<Hosted> {
  const fake = createFakeAgentSession({ sessionId });
  const wrapper = new AgentSessionWrapper(fake.inner, source, "/work/project", undefined, {
    background: source === "scheduled",
  });
  wrapper.start();
  const pair = createMemoryLinkPair();
  const host = createAgentHost({
    link: pair.host,
    idleExitMs: 60_000,
    openSession: async () => ({ runtime: wrapper }),
    onStop: () => {},
  });
  pair.host.onFrame((frame) => {
    if (frame.type === "command") host.handleCommand(frame);
  });
  const runtime = createAgentHostRuntime({
    link: pair.mother,
    request: { sessionId, sessionFile: null, cwd: "/work/project", source },
  });
  await runtime.ready();
  registerSessionRuntime(sessionId, runtime);
  return { fake, wrapper, runtime };
}

function disposeHosted(sessionId: string, hosted: Hosted): void {
  unregisterSessionRuntime(sessionId);
  hosted.runtime.destroy();
  hosted.wrapper.destroy();
}

interface HookHarness {
  errors: { hook: PromptInjectionHookName; error: unknown }[];
  fire(hook: PromptInjectionHookName, event: unknown): void;
}

function hookHarness(resolveTarget: () => PromptInjectionActionTarget | null | undefined): HookHarness {
  const handlers: Partial<Record<PromptInjectionHookName, (event: unknown) => void>> = {};
  const errors: { hook: PromptInjectionHookName; error: unknown }[] = [];
  registerAgentLoopPromptInjectionHooks(
    {
      onToolResult: (handler) => {
        handlers.tool_result = handler;
        return () => {};
      },
      onTurnEnd: (handler) => {
        handlers.turn_end = handler;
        return () => {};
      },
    },
    { resolveTarget, onError: (hook, error) => errors.push({ hook, error }) },
  );
  return {
    errors,
    fire: (hook, event) => handlers[hook]?.(event),
  };
}

describe("prompt injection action over the RPC command channel", () => {
  it("registers an injection through a session command and returns its id and scope", async () => {
    createSandbox("pi-work-injection-rpc-");
    const { wrapper } = plainWrapper("rpc-session-1");
    try {
      const outcome = await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "REMEMBER THIS",
        scope: "request",
        source: "ui",
      });

      expect(outcome).toMatchObject({ ok: true, action: "register", id: "note", scope: "request" });
      expect(nextRequest(wrapper.promptInjections.list()).system).toContain(
        "<injected_note>\nREMEMBER THIS\n</injected_note>",
      );

      wrapper.promptInjections.endRequest();
      expect(nextRequest(wrapper.promptInjections.list()).system).not.toContain("REMEMBER THIS");
    } finally {
      wrapper.destroy();
    }
  });

  it("lists, revokes and clears through the same command channel", async () => {
    createSandbox("pi-work-injection-rpc-list-");
    const { wrapper } = plainWrapper("rpc-session-2");
    try {
      await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "a",
        text: "A",
        scope: "session",
        source: "ui",
      });
      await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "b",
        text: "B",
        scope: "session",
        source: "tool",
      });

      expect(await wrapper.send({ type: "prompt_injection", action: "list" })).toMatchObject({
        ok: true,
        entries: [{ id: "a" }, { id: "b" }],
      });
      expect(await wrapper.send({ type: "prompt_injection", action: "revoke", id: "a" })).toMatchObject({
        ok: true,
        entry: { id: "a" },
      });
      expect(await wrapper.send({ type: "prompt_injection", action: "clear", source: "tool" })).toMatchObject({
        ok: true,
        entries: [{ id: "b" }],
      });
      expect(wrapper.promptInjections.list()).toEqual([]);
    } finally {
      wrapper.destroy();
    }
  });
});

describe("prompt injection from external triggers and unattended sessions", () => {
  it("applies an externally registered request injection to the next request and expires it after", async () => {
    createSandbox("pi-work-injection-external-");
    const sessionId = "external-session-1";
    const hosted = await hostedSession(sessionId);
    try {
      const outcome = await promptInjectionAction(sessionId, {
        action: "register",
        id: "external",
        text: "EXTERNAL NOTE",
        scope: "request",
        source: "external",
      });

      expect(outcome).toMatchObject({ ok: true, action: "register", id: "external", scope: "request" });
      expect(nextRequest(hosted.wrapper.promptInjections.list()).system).toContain(
        "<injected_external>\nEXTERNAL NOTE\n</injected_external>",
      );

      hosted.wrapper.promptInjections.endRequest();
      expect(nextRequest(hosted.wrapper.promptInjections.list()).system).not.toContain("EXTERNAL NOTE");
      expect(await promptInjectionAction(sessionId, { action: "list" })).toMatchObject({ ok: true, entries: [] });
    } finally {
      disposeHosted(sessionId, hosted);
    }
  });

  it("reaches an unattended scheduled session through the same entry point as a foreground session", async () => {
    createSandbox("pi-work-injection-scheduled-");
    const scheduledId = "scheduled-session-1";
    const foregroundId = "foreground-session-1";
    const scheduled = await hostedSession(scheduledId, "scheduled");
    const foreground = plainWrapper(foregroundId);
    registerSessionRuntime(foregroundId, foreground.wrapper);
    try {
      expect(scheduled.wrapper.isBackgroundSession).toBe(true);
      const scheduledOutcome = await promptInjectionAction(scheduledId, {
        action: "register",
        id: "reminder",
        text: "SCHEDULED REMINDER",
        scope: "run",
        source: "scheduler",
      });
      const foregroundOutcome = await promptInjectionAction(foregroundId, {
        action: "register",
        id: "reminder",
        text: "FOREGROUND REMINDER",
        scope: "run",
        source: "tool",
      });

      expect(scheduledOutcome).toMatchObject({ ok: true, id: "reminder", scope: "run" });
      expect(foregroundOutcome).toMatchObject({ ok: true, id: "reminder", scope: "run" });
      expect(nextRequest(scheduled.wrapper.promptInjections.list()).system).toContain("SCHEDULED REMINDER");
      expect(nextRequest(foreground.wrapper.promptInjections.list()).system).toContain("FOREGROUND REMINDER");
    } finally {
      unregisterSessionRuntime(foregroundId);
      foreground.wrapper.destroy();
      disposeHosted(scheduledId, scheduled);
    }
  });

  it("keeps the registered entries scoped to the session that received the action", async () => {
    createSandbox("pi-work-injection-isolation-");
    const firstId = "isolation-session-1";
    const secondId = "isolation-session-2";
    const first = plainWrapper(firstId);
    const second = plainWrapper(secondId);
    registerSessionRuntime(firstId, first.wrapper);
    registerSessionRuntime(secondId, second.wrapper);
    try {
      await promptInjectionAction(firstId, {
        action: "register",
        id: "private",
        text: "FIRST SESSION ONLY",
        scope: "session",
        source: "tool",
      });

      expect(nextRequest(first.wrapper.promptInjections.list()).system).toContain("FIRST SESSION ONLY");
      expect(nextRequest(second.wrapper.promptInjections.list()).system).not.toContain("FIRST SESSION ONLY");
    } finally {
      unregisterSessionRuntime(firstId);
      unregisterSessionRuntime(secondId);
      first.wrapper.destroy();
      second.wrapper.destroy();
    }
  });
});

describe("prompt injection hooks inside the agent loop", () => {
  it("registers an injection from a tool result and carries it into the next request", async () => {
    createSandbox("pi-work-injection-tool-hook-");
    const { wrapper } = plainWrapper("hook-session-1");
    try {
      const harness = hookHarness(() => wrapper.promptInjections);
      harness.fire("tool_result", {
        toolName: "read",
        toolCallId: "call-1",
        isError: false,
        details: {
          promptInjection: {
            action: "register",
            id: "after-read",
            text: "AFTER READ",
            scope: "request",
            source: "tool",
          },
        },
      });

      expect(harness.errors).toEqual([]);
      expect(wrapper.promptInjections.list().map((entry) => entry.id)).toEqual(["after-read"]);
      expect(nextRequest(wrapper.promptInjections.list()).system).toContain(
        "<injected_after-read>\nAFTER READ\n</injected_after-read>",
      );
    } finally {
      wrapper.destroy();
    }
  });

  it("registers an injection at turn end and drops run scope when the agent run ends", async () => {
    createSandbox("pi-work-injection-turn-hook-");
    const { fake, wrapper } = plainWrapper("hook-session-2");
    try {
      const harness = hookHarness(() => wrapper.promptInjections);
      harness.fire("turn_end", {
        turnIndex: 0,
        promptInjection: {
          action: "register",
          id: "after-turn",
          text: "AFTER TURN",
          scope: "run",
          source: "extension",
        },
      });

      expect(harness.errors).toEqual([]);
      expect(nextRequest(wrapper.promptInjections.list()).system).toContain("AFTER TURN");

      fake.push({ type: "agent_end", messages: [], willRetry: false });
      expect(nextRequest(wrapper.promptInjections.list()).system).not.toContain("AFTER TURN");
    } finally {
      wrapper.destroy();
    }
  });

  it("reports hook failures without throwing into the agent loop", async () => {
    createSandbox("pi-work-injection-hook-errors-");
    const { wrapper } = plainWrapper("hook-session-3");
    try {
      const harness = hookHarness(() => wrapper.promptInjections);
      expect(() =>
        harness.fire("tool_result", {
          toolName: "read",
          details: { promptInjection: { action: "register", id: "bad", text: "  ", scope: "request", source: "tool" } },
        }),
      ).not.toThrow();
      expect(harness.errors).toHaveLength(1);
      expect(harness.errors[0]?.hook).toBe("tool_result");
      expect(wrapper.promptInjections.list()).toEqual([]);

      const throwing = hookHarness(() => ({
        register: () => {
          throw new Error("storage exploded");
        },
        revoke: () => null,
        clear: () => [],
        list: () => [],
      }));
      expect(() =>
        throwing.fire("turn_end", {
          promptInjection: { action: "register", id: "boom", text: "x", scope: "run", source: "extension" },
        }),
      ).not.toThrow();
      expect(throwing.errors).toHaveLength(1);

      expect(() =>
        hookHarness(() => {
          throw new Error("target lookup exploded");
        }).fire("turn_end", {
          promptInjection: { action: "register", id: "boom", text: "x", scope: "run", source: "extension" },
        }),
      ).not.toThrow();
    } finally {
      wrapper.destroy();
    }
  });

  it("leaves the session usable after a rejected hook payload", async () => {
    createSandbox("pi-work-injection-hook-recovery-");
    const { wrapper } = plainWrapper("hook-session-4");
    try {
      const harness = hookHarness(() => wrapper.promptInjections);
      harness.fire("tool_result", {
        details: { promptInjection: { action: "register", id: "bad", text: "", scope: "request", source: "tool" } },
      });
      harness.fire("tool_result", {
        details: {
          promptInjection: {
            action: "register",
            id: "good",
            text: "GOOD NOTE",
            scope: "request",
            source: "tool",
          },
        },
      });

      expect(wrapper.promptInjections.list().map((entry) => entry.id)).toEqual(["good"]);
      expect(nextRequest(wrapper.promptInjections.list()).system).toContain("GOOD NOTE");
    } finally {
      wrapper.destroy();
    }
  });
});

describe("prompt injection invalid input and caller failures", () => {
  it("rejects empty text, unknown scopes and unknown actions without breaking the session", async () => {
    createSandbox("pi-work-injection-invalid-");
    const { wrapper } = plainWrapper("invalid-session-1");
    try {
      const emptyText = await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "   ",
        scope: "request",
        source: "ui",
      });
      const unknownScope = await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "text",
        scope: "forever",
        source: "ui",
      });
      const unknownAction = await wrapper.send({ type: "prompt_injection", action: "explode" });

      expect(emptyText).toMatchObject({ ok: false, code: "invalid_input" });
      expect(unknownScope).toMatchObject({ ok: false, code: "invalid_input" });
      expect(unknownAction).toMatchObject({ ok: false, code: "invalid_input" });
      expect(wrapper.promptInjections.list()).toEqual([]);

      const valid = await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "STILL ALIVE",
        scope: "request",
        source: "ui",
      });
      expect(valid).toMatchObject({ ok: true, id: "note", scope: "request" });
      expect(nextRequest(wrapper.promptInjections.list()).system).toContain("STILL ALIVE");
    } finally {
      wrapper.destroy();
    }
  });

  it("overwrites a duplicate id in place instead of duplicating it", async () => {
    createSandbox("pi-work-injection-duplicate-");
    const { wrapper } = plainWrapper("duplicate-session-1");
    try {
      await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "FIRST",
        scope: "request",
        source: "ui",
      });
      const overwritten = await wrapper.send({
        type: "prompt_injection",
        action: "register",
        id: "note",
        text: "SECOND",
        scope: "session",
        source: "ui",
      });

      expect(overwritten).toMatchObject({ ok: true, id: "note", scope: "session" });
      expect(wrapper.promptInjections.list()).toMatchObject([{ id: "note", text: "SECOND", scope: "session" }]);
      const system = nextRequest(wrapper.promptInjections.list()).system;
      expect(system).toContain("<injected_note>\nSECOND\n</injected_note>");
      expect(system).not.toContain("FIRST");
    } finally {
      wrapper.destroy();
    }
  });

  it("reports missing sessions and failed session sends as outcomes instead of throwing", async () => {
    createSandbox("pi-work-injection-unavailable-");
    expect(await promptInjectionAction("missing-session", { action: "list" })).toMatchObject({
      ok: false,
      code: "session_unavailable",
    });
    expect(await promptInjectionAction("", { action: "list" })).toMatchObject({
      ok: false,
      code: "session_unavailable",
    });

    const brokenId = "broken-session-1";
    registerSessionRuntime(brokenId, {
      isAlive: () => true,
      send: async () => {
        throw new Error("the agent host link is down");
      },
    } as unknown as SessionRuntime);
    try {
      await expect(
        promptInjectionAction(brokenId, {
          action: "register",
          id: "note",
          text: "text",
          scope: "request",
          source: "ui",
        }),
      ).resolves.toMatchObject({ ok: false, code: "action_failed" });
    } finally {
      unregisterSessionRuntime(brokenId);
    }
  });

  it("rejects invalid input through the server action helper without touching a session", async () => {
    createSandbox("pi-work-injection-invalid-helper-");
    const { wrapper } = plainWrapper("invalid-helper-1");
    try {
      expect(await promptInjectionAction("invalid-helper-1", { action: "revoke", id: " " })).toMatchObject({
        ok: false,
        code: "invalid_input",
      });
      expect(await promptInjectionAction("invalid-helper-1", { action: "clear", scope: "forever" })).toMatchObject({
        ok: false,
        code: "invalid_input",
      });
      expect(await promptInjectionAction("invalid-helper-1", null)).toMatchObject({
        ok: false,
        code: "invalid_input",
      });
      expect(wrapper.promptInjections.list()).toEqual([]);
    } finally {
      wrapper.destroy();
    }
  });
});
