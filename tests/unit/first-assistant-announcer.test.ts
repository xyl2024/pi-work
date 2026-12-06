import { describe, expect, it } from "vitest";
import { createFirstAssistantAnnouncer } from "@/lib/client/first-assistant-announcer";

function roles(...items: string[]): { role: string }[] {
  return items.map((role) => ({ role }));
}

describe("first assistant announcer", () => {
  it("stays silent while only user messages exist", () => {
    const announcer = createFirstAssistantAnnouncer();
    expect(announcer.next({ sessionId: "s1", messages: roles("user") })).toBe(false);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "user") })).toBe(false);
  });

  it("announces once when the first assistant message shows up", () => {
    const announcer = createFirstAssistantAnnouncer();
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant") })).toBe(true);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant", "assistant") })).toBe(false);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant", "user", "assistant") })).toBe(false);
  });

  it("announces independently per session", () => {
    const announcer = createFirstAssistantAnnouncer();
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant") })).toBe(true);
    expect(announcer.next({ sessionId: "s2", messages: roles("user", "assistant") })).toBe(true);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant") })).toBe(false);
    expect(announcer.next({ sessionId: "s2", messages: roles("user", "assistant") })).toBe(false);
  });

  it("does not spend the announcement while the session has no id", () => {
    const announcer = createFirstAssistantAnnouncer();
    expect(announcer.next({ sessionId: null, messages: roles("user", "assistant") })).toBe(false);
    expect(announcer.next({ sessionId: undefined, messages: roles("user", "assistant") })).toBe(false);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant") })).toBe(true);
  });

  it("ignores empty message lists and keeps the next session untouched", () => {
    const announcer = createFirstAssistantAnnouncer();
    expect(announcer.next({ sessionId: "s1", messages: [] })).toBe(false);
    expect(announcer.next({ sessionId: "s1", messages: roles("user", "assistant") })).toBe(true);
    expect(announcer.next({ sessionId: "s2", messages: [] })).toBe(false);
    expect(announcer.next({ sessionId: "s2", messages: roles("assistant") })).toBe(true);
  });
});
