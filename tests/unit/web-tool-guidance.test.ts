import { describe, expect, it } from "vitest";
import { webFetchTool, webSearchTool } from "@/lib/server/web-tools";
import { renderRequestSystemPrompt } from "@/lib/server/system-prompt/request";
import { WEB_FETCH_PROMPT_GUIDELINES, WEB_SEARCH_PROMPT_GUIDELINES } from "@/lib/shared/web-tools";
import { sandboxPolicyIn } from "./system-prompt-context";

describe("web tool prompt guidance", () => {
  it("ships each guidance set on its deferred tool definition", () => {
    expect(webSearchTool.exposure).toBe("deferred");
    expect(webFetchTool.exposure).toBe("deferred");
    expect(webSearchTool.promptGuidelines).toEqual([...WEB_SEARCH_PROMPT_GUIDELINES]);
    expect(webFetchTool.promptGuidelines).toEqual([...WEB_FETCH_PROMPT_GUIDELINES]);
  });

  it("names both tools in descriptions that tool_search can index", () => {
    expect(webSearchTool.description).toContain("web_search");
    expect(webFetchTool.description).toContain("web_fetch");
    for (const tool of [webSearchTool, webFetchTool]) {
      expect(tool.description).toContain("Search terms:");
    }
  });

  it("keeps the web guidance out of the system prompt even when the tools are named", () => {
    const rendered = renderRequestSystemPrompt(
      { channel: "default" },
      {
        cwd: "/work/project",
        toolNames: ["read", "bash", "web_search", "web_fetch"],
        sandboxPolicy: sandboxPolicyIn("read-only"),
        memoryBlock: null,
        visualReplies: false,
        language: "en",
      },
    );
    expect(rendered.text).not.toContain("`web_search`");
    expect(rendered.text).not.toContain("web_fetch");
    expect(rendered.text).not.toContain(WEB_SEARCH_PROMPT_GUIDELINES[0]);
    expect(rendered.text).not.toContain(WEB_FETCH_PROMPT_GUIDELINES[0]);
  });
});
