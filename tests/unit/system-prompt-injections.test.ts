import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import {
  detectSystemPromptChange,
  forgetSystemPromptChangeBaseline,
} from "@/lib/server/system-prompt/change-detection";
import {
  createPromptInjectionState,
  persistentPromptInjectionsFromBranch,
  promptInjectionsToRender,
} from "@/lib/server/system-prompt/injections";
import { projectSystemPromptMessages } from "@/lib/server/system-prompt/projection";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { AgentSessionWrapper } from "@/lib/server/rpc-manager";
import { SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, promptInjectionLabelKey } from "@/lib/shared/system-prompt-injections";
import { createFakeAgentSession } from "./support/fake-agent-session";
import { sandboxPolicyIn } from "./system-prompt-context";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pi-work-injections-"));
  created.push(dir);
  return dir;
}

function fakeClock() {
  let now = 1000;
  return {
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("prompt injection state machine", () => {
  it("registers in order and overwrites the same id with a refreshed scope and clock", () => {
    const clock = fakeClock();
    const state = createPromptInjectionState({ now: clock.now });
    const first = state.register({ id: "alpha", text: "A", scope: "session", source: "tool" });
    clock.advance(5);
    const second = state.register({ id: "beta", text: "B", scope: "request", source: "ui" });
    clock.advance(5);
    const overwritten = state.register({ id: "alpha", text: "A2", scope: "run", source: "ui" });

    expect(first).toEqual({ id: "alpha", text: "A", scope: "session", source: "tool", createdAt: 1000 });
    expect(overwritten).toEqual({ id: "alpha", text: "A2", scope: "run", source: "ui", createdAt: 1010 });
    expect(state.list()).toEqual([overwritten, second]);
  });

  it("revokes by id and clears by source or scope idempotently", () => {
    const state = createPromptInjectionState({ now: () => 1 });
    state.register({ id: "alpha", text: "A", scope: "session", source: "tool" });
    state.register({ id: "beta", text: "B", scope: "request", source: "ui" });
    state.register({ id: "gamma", text: "G", scope: "session", source: "ui" });

    expect(state.revoke("missing")).toBeNull();
    expect(state.revoke("alpha")).toMatchObject({ id: "alpha" });
    expect(state.revoke("alpha")).toBeNull();
    expect(state.clear({ source: "ui" }).map((entry) => entry.id)).toEqual(["beta", "gamma"]);
    expect(state.clear({ source: "ui" })).toEqual([]);

    state.register({ id: "delta", text: "D", scope: "session", source: "tool" });
    state.register({ id: "epsilon", text: "E", scope: "run", source: "tool" });
    expect(state.clear({ scope: "session" }).map((entry) => entry.id)).toEqual(["delta"]);
    expect(state.clear({ scope: "session" })).toEqual([]);
    expect(state.clear().map((entry) => entry.id)).toEqual(["epsilon"]);
    expect(state.list()).toEqual([]);
  });

  it("ends request scope after one request and run scope at the run boundary", () => {
    const state = createPromptInjectionState({ now: () => 1 });
    state.register({ id: "request", text: "R", scope: "request", source: "tool" });
    state.register({ id: "run", text: "U", scope: "run", source: "tool" });
    state.register({ id: "session", text: "S", scope: "session", source: "tool" });
    state.register({ id: "persistent", text: "P", scope: "persistent", source: "tool" });

    expect(state.endRequest().map((entry) => entry.id)).toEqual(["request"]);
    expect(state.endRequest()).toEqual([]);
    expect(state.list().map((entry) => entry.id)).toEqual(["run", "session", "persistent"]);

    expect(state.endRun().map((entry) => entry.id)).toEqual(["run"]);
    expect(state.endRun()).toEqual([]);
    expect(state.list().map((entry) => entry.id)).toEqual(["session", "persistent"]);
  });

  it("rejects empty ids, empty text and unknown scopes", () => {
    const state = createPromptInjectionState();
    expect(() => state.register({ id: " ", text: "x", scope: "session", source: "tool" })).toThrow();
    expect(() => state.register({ id: "x", text: "  ", scope: "session", source: "tool" })).toThrow();
    expect(() => state.register({ id: "x", text: "x", scope: "forever" as never, source: "tool" })).toThrow();
    expect(() => state.register({ id: "x", text: "x", scope: "session", source: " " })).toThrow();
  });
});

describe("prompt injection persistence", () => {
  it("writes only persistent injections as custom entries and restores them from the leaf path", () => {
    const dir = tempDir();
    const sm = SessionManager.create(dir, dir);
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as never);
    const messagesBefore = sm.buildSessionContext().messages.length;
    const state = createPromptInjectionState({
      now: () => 123,
      persist: (entry) => {
        sm.appendCustomEntry(SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, entry);
      },
    });

    state.register({ id: "keep", text: "persist me", scope: "persistent", source: "tool" });
    state.register({ id: "temp-session", text: "session", scope: "session", source: "tool" });
    state.register({ id: "temp-request", text: "request", scope: "request", source: "tool" });
    state.register({ id: "temp-run", text: "run", scope: "run", source: "tool" });

    expect(sm.buildSessionContext().messages.length).toBe(messagesBefore);
    const file = sm.getSessionFile()!;
    const lines = readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type?: string; customType?: string; data?: unknown });
    const custom = lines.filter(
      (line) => line.type === "custom" && line.customType === SYSTEM_PROMPT_INJECTION_ENTRY_TYPE,
    );
    expect(custom).toHaveLength(1);
    expect(custom[0].data).toEqual({
      version: 1,
      action: "set",
      entry: { id: "keep", text: "persist me", scope: "persistent", source: "tool", createdAt: 123 },
    });

    const reopened = SessionManager.open(file);
    const restored = persistentPromptInjectionsFromBranch(reopened.getBranch());
    expect(restored).toEqual([{ id: "keep", text: "persist me", scope: "persistent", source: "tool", createdAt: 123 }]);
    const next = createPromptInjectionState({ now: () => 999 });
    next.restorePersistent(restored);
    expect(next.list()).toEqual(restored);
  });

  it("records removals and scope downgrades so reload does not resurrect them", () => {
    const dir = tempDir();
    const sm = SessionManager.create(dir, dir);
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as never);
    const state = createPromptInjectionState({
      now: () => 1,
      persist: (entry) => {
        sm.appendCustomEntry(SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, entry);
      },
    });

    state.register({ id: "keep", text: "one", scope: "persistent", source: "tool" });
    state.register({ id: "revoked", text: "two", scope: "persistent", source: "tool" });
    state.register({ id: "downgraded", text: "three", scope: "persistent", source: "tool" });
    state.register({ id: "cleared", text: "four", scope: "persistent", source: "task" });
    state.revoke("revoked");
    state.register({ id: "downgraded", text: "three", scope: "session", source: "tool" });
    state.clear({ source: "task" });
    state.register({ id: "keep", text: "one updated", scope: "persistent", source: "tool" });

    const reopened = SessionManager.open(sm.getSessionFile()!);
    expect(persistentPromptInjectionsFromBranch(reopened.getBranch())).toEqual([
      { id: "keep", text: "one updated", scope: "persistent", source: "tool", createdAt: 1 },
    ]);
  });

  it("restores only persistent entries on the current leaf path", () => {
    const dir = tempDir();
    const sm = SessionManager.create(dir, dir);
    const user = sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as never);
    const state = createPromptInjectionState({
      now: () => 7,
      persist: (entry) => {
        sm.appendCustomEntry(SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, entry);
      },
    });
    state.register({ id: "branch-only", text: "branch", scope: "persistent", source: "tool" });
    const injectionEntry = sm.getLeafId()!;

    sm.branch(user);
    expect(persistentPromptInjectionsFromBranch(sm.getBranch())).toEqual([]);
    sm.branch(injectionEntry);
    expect(persistentPromptInjectionsFromBranch(sm.getBranch()).map((entry) => entry.id)).toEqual(["branch-only"]);
  });
});

describe("prompt injection rendering, projection and change detection", () => {
  const snapshot = (injections: ReturnType<typeof promptInjectionsToRender>, language: "en" | "zh" = "zh") => ({
    cwd: "/work/project",
    toolNames: ["read"],
    skills: [],
    contextFiles: [],
    sandboxPolicy: sandboxPolicyIn("read-only"),
    memoryBlock: null,
    visualReplies: false,
    language,
    piDocsEnabled: true,
    appendBase: [],
    injections,
  });

  const render = (state: ReturnType<typeof createPromptInjectionState>, language: "en" | "zh" = "zh") =>
    renderRequestSystemPrompt({ channel: "default" }, snapshot(promptInjectionsToRender(state.list()), language));

  it("renders active injections after declarative segments in order without translating their text", () => {
    const state = createPromptInjectionState({ now: () => 1 });
    state.register({ id: "reminder", text: "Be concise in your responses", scope: "request", source: "tool" });
    state.register({ id: "note one", text: "SECOND", scope: "session", source: "ui" });

    const rendered = render(state);

    expect(
      rendered.segments
        .slice(-2)
        .map((segment) => ({ id: segment.id, labelKey: segment.labelKey, text: segment.text })),
    ).toEqual([
      {
        id: "reminder",
        labelKey: promptInjectionLabelKey({ id: "reminder", source: "tool" }),
        text: "Be concise in your responses",
      },
      { id: "note one", labelKey: promptInjectionLabelKey({ id: "note one", source: "ui" }), text: "SECOND" },
    ]);
    expect(rendered.segments.slice(0, -2).map((segment) => segment.id)).toContain("cwd");
    expect(rendered.text).toContain("回复保持简洁");
    expect(
      rendered.text.endsWith(
        [
          "<injected_reminder>",
          "Be concise in your responses",
          "</injected_reminder>",
          "",
          "<injected_note_one>",
          "SECOND",
          "</injected_note_one>",
        ].join("\n"),
      ),
    ).toBe(true);
  });

  it("projects active injections into the next request and drops them after consumption or revoke", () => {
    const state = createPromptInjectionState({ now: () => 1 });
    state.register({ id: "reminder", text: "REMINDER TEXT", scope: "request", source: "tool" });
    state.register({ id: "helper", text: "HELPER TEXT", scope: "session", source: "ui" });
    const head = {
      role: "system",
      content: "",
      toolsAdded: [{ name: "read", description: "Read", parameters: { type: "object", properties: {}, required: [] } }],
      timestamp: 10,
    };
    const user = { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 20 };

    const first = render(state);
    const projectedFirst = projectSystemPromptMessages([head, user], first.text);
    expect(projectedFirst).toHaveLength(2);
    expect(projectedFirst[0]?.content).toContain("<injected_reminder>\nREMINDER TEXT\n</injected_reminder>");
    expect(projectedFirst[0]?.content).toContain("<injected_helper>\nHELPER TEXT\n</injected_helper>");

    state.endRequest();
    const second = render(state);
    const projectedSecond = projectSystemPromptMessages(projectedFirst, second.text);
    expect(projectedSecond[0]?.content).not.toContain("injected_reminder");
    expect(projectedSecond[0]?.content).toContain("injected_helper");

    state.revoke("helper");
    const third = render(state);
    expect(projectSystemPromptMessages(projectedSecond, third.text)[0]?.content).not.toContain("injected_helper");
  });

  it("reports added, updated and removed injection segments while keeping injection text untranslated", () => {
    const sessionId = randomUUID();
    const state = createPromptInjectionState({ now: () => 1 });
    state.register({ id: "reminder", text: "Be concise in your responses", scope: "session", source: "tool" });

    const run = () => {
      const rendered = render(state);
      const entry = detectSystemPromptChange({
        sessionId,
        channel: "default",
        language: "zh",
        finalSystemPrompt: rendered.text,
        structured: rendered.segments,
        hasExistingEntry: () => false,
      });
      return { rendered, entry };
    };

    const initial = run();
    expect(initial.rendered.text).toContain("Be concise in your responses");
    expect(initial.entry!.segments.find((segment) => segment.id === "reminder")).toEqual({
      id: "reminder",
      labelKey: "tool:reminder",
      mono: false,
      status: "added",
    });

    state.register({ id: "reminder", text: "SECOND", scope: "session", source: "tool" });
    const updated = run();
    expect(updated.entry!.segments).toEqual([
      { id: "reminder", labelKey: "tool:reminder", mono: false, status: "updated" },
    ]);

    state.revoke("reminder");
    const removed = run();
    expect(removed.entry!.segments).toEqual([
      { id: "reminder", labelKey: "tool:reminder", mono: false, status: "removed" },
    ]);
    forgetSystemPromptChangeBaseline(sessionId);
  });
});

describe("session wrapper prompt injection lifecycle", () => {
  it("restores persistent entries, clears run entries at agent_end and drops session entries on reopen", () => {
    const dir = tempDir();
    const sm = SessionManager.create(dir, dir);
    sm.appendMessage({ role: "user", content: [{ type: "text", text: "hi" }], timestamp: 1 } as never);
    const seed = createPromptInjectionState({
      now: () => 5,
      persist: (entry) => {
        sm.appendCustomEntry(SYSTEM_PROMPT_INJECTION_ENTRY_TYPE, entry);
      },
    });
    seed.register({ id: "durable", text: "durable", scope: "persistent", source: "tool" });

    const fake = createFakeAgentSession({ sessionId: sm.getSessionId() });
    const wrapper = new AgentSessionWrapper({ ...fake.inner, sessionManager: sm }, "user", dir);
    wrapper.start();
    expect(wrapper.listPromptInjections().map((entry) => entry.id)).toEqual(["durable"]);

    wrapper.registerPromptInjection({ id: "turn", text: "turn", scope: "run", source: "tool" });
    wrapper.registerPromptInjection({ id: "memory-only", text: "memory", scope: "session", source: "tool" });
    expect(wrapper.listPromptInjections().map((entry) => entry.id)).toEqual(["durable", "turn", "memory-only"]);

    fake.push({ type: "agent_end", messages: [], willRetry: false });
    expect(wrapper.listPromptInjections().map((entry) => entry.id)).toEqual(["durable", "memory-only"]);
    wrapper.destroy();

    const reopened = SessionManager.open(sm.getSessionFile()!);
    const fakeReopened = createFakeAgentSession({ sessionId: reopened.getSessionId() });
    const next = new AgentSessionWrapper({ ...fakeReopened.inner, sessionManager: reopened }, "user", dir);
    expect(next.listPromptInjections().map((entry) => entry.id)).toEqual(["durable"]);
  });
});
