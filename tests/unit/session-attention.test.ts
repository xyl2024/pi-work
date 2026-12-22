import { describe, expect, it } from "vitest";
import { sessionAttentionById } from "@/lib/shared/session-attention";

describe("sessionAttentionById", () => {
  it("maps a session with a pending question to the question dot", () => {
    const attention = sessionAttentionById(["s1"]);

    expect([...attention.entries()]).toEqual([["s1", "question"]]);
  });

  it("keeps different sessions on their own dots", () => {
    const attention = sessionAttentionById(["s1", "s2"]);

    expect(attention.get("s1")).toBe("question");
    expect(attention.get("s2")).toBe("question");
  });

  it("collapses several pending questions of one session into one entry", () => {
    const attention = sessionAttentionById(["s1", "s1", "s1"]);

    expect(attention.size).toBe(1);
    expect(attention.get("s1")).toBe("question");
  });

  it("is empty when nothing is pending", () => {
    expect(sessionAttentionById([]).size).toBe(0);
  });
});
