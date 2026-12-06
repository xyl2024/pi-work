import { describe, expect, it } from "vitest";
import {
  formatSkillMessage,
  parseSlashPrefix,
  rankSlashResources,
  type SlashResource,
} from "@/lib/shared/slash-commands";

const skill = (name: string, description = ""): SlashResource => ({
  source: "skill",
  name,
  command: `skill:${name}`,
  description,
  path: "",
});

const names = (items: SlashResource[]): string[] => items.map((item) => item.name);

describe("rankSlashResources", () => {
  it("ranks a command match above description-only matches", () => {
    const resources = [
      skill("code-review", "Review the changes since a fixed point"),
      skill("implement", "Implement a piece of work based on a spec"),
      skill("implement-spec", "Implement the result of /to-spec"),
      skill("loop-me", "Grill me about specs"),
      skill("retro", "Conduct a retrospective"),
    ];

    expect(names(rankSlashResources(resources, "spec"))[0]).toBe("implement-spec");
  });

  it("prefers shorter commands when both share a prefix", () => {
    const resources = [skill("implement-spec"), skill("implement")];
    expect(names(rankSlashResources(resources, "implement"))).toEqual(["implement", "implement-spec"]);
  });

  it("drops resources that match nothing", () => {
    const resources = [skill("retro", "Conduct a retrospective"), skill("spec-report")];
    expect(names(rankSlashResources(resources, "zzz"))).toEqual([]);
    expect(names(rankSlashResources(resources, "spec"))).toEqual(["spec-report", "retro"]);
  });

  it("keeps the input order for an empty query", () => {
    const resources = [skill("retro"), skill("code-review")];
    expect(names(rankSlashResources(resources, ""))).toEqual(["retro", "code-review"]);
  });
});

describe("formatSkillMessage", () => {
  it("puts every selected skill command before the user's text", () => {
    const picked = [skill("tdd"), skill("codebase-design")];
    expect(formatSkillMessage(picked, "  帮我设计这个模块 ")).toBe(
      "/skill:tdd /skill:codebase-design 帮我设计这个模块",
    );
  });

  it("keeps a skill picked twice only once", () => {
    expect(formatSkillMessage([skill("tdd"), skill("tdd")], "fix it")).toBe("/skill:tdd fix it");
  });

  it("omits the trailing space when there is no user text", () => {
    expect(formatSkillMessage([skill("tdd")], "   ")).toBe("/skill:tdd");
    expect(formatSkillMessage([], "just text")).toBe("just text");
  });
});

describe("parseSlashPrefix", () => {
  const resources = [skill("tdd"), skill("codebase-design")];

  it("recognizes every leading command and keeps the rest as the arguments", () => {
    expect(parseSlashPrefix("/skill:tdd /skill:codebase-design 设计模块", resources)).toEqual({
      items: [resources[0], resources[1]],
      args: "设计模块",
    });
  });

  it("dedupes repeated commands but still consumes them", () => {
    expect(parseSlashPrefix("/skill:tdd /skill:tdd fix", resources)).toEqual({
      items: [resources[0]],
      args: "fix",
    });
  });

  it("stops at the first token, so a known command after it stays as text", () => {
    expect(parseSlashPrefix("/skill:tdd 先看这个 /skill:codebase-design", resources)).toEqual({
      items: [resources[0]],
      args: "先看这个 /skill:codebase-design",
    });
  });

  it("returns null unless the message starts with a known command", () => {
    expect(parseSlashPrefix("你好 /skill:tdd", resources)).toBeNull();
    expect(parseSlashPrefix("/skill:missing", resources)).toBeNull();
    expect(parseSlashPrefix("", resources)).toBeNull();
  });
});
