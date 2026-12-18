import { describe, expect, it } from "vitest";
import { webFetchTool, webSearchTool } from "@/lib/server/web-tools";
import { WEB_FETCH_PROMPT_GUIDELINES, WEB_SEARCH_PROMPT_GUIDELINES } from "@/lib/shared/web-tools";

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
});
