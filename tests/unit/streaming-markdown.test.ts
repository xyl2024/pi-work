import { describe, expect, it } from "vitest";
import { closeOpenFence } from "@/lib/client/streaming-markdown";

describe("closeOpenFence", () => {
  it("closes an unclosed backtick fence", () => {
    expect(closeOpenFence("text\n\n```ts\nconst a = 1;")).toBe("text\n\n```ts\nconst a = 1;\n```");
  });

  it("closes an unclosed tilde fence with tildes", () => {
    expect(closeOpenFence("~~~python\nprint(1)")).toBe("~~~python\nprint(1)\n~~~");
  });

  it("leaves a balanced fence untouched", () => {
    const text = "```ts\nconst a = 1;\n```\nafter";
    expect(closeOpenFence(text)).toBe(text);
  });

  it("keeps the closing fence as wide as the opening one", () => {
    expect(closeOpenFence("````md\n```inner\n````")).toBe("````md\n```inner\n````");
    expect(closeOpenFence("````md\n```inner")).toBe("````md\n```inner\n````");
  });

  it("ignores inline code and indented blocks", () => {
    expect(closeOpenFence("use ``` to fence")).toBe("use ``` to fence");
    expect(closeOpenFence("    ```\n    code")).toBe("    ```\n    code");
  });

  it("does not add a second fence at the end of a newline", () => {
    expect(closeOpenFence("```\na\n```\n")).toBe("```\na\n```\n");
    expect(closeOpenFence("```\na\n")).toBe("```\na\n```");
  });
});
