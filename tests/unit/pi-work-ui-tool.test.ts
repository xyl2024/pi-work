import { describe, expect, it } from "vitest";
import { piWorkUiTool } from "@/lib/server/pi-work-ui-tool";
import {
  PI_WORK_UI_CATALOG_COMPONENTS,
  PI_WORK_UI_COMPONENT_COUNT,
  PI_WORK_UI_SCHEMA_NAME_LIMIT,
} from "@/lib/shared/pi-work-ui-catalog";
import {
  PI_WORK_UI_GET_SCHEMA_ACTION,
  PI_WORK_UI_LIST_ACTION,
  PI_WORK_UI_RENDER_ACTION,
  PI_WORK_UI_SEARCH_ACTION,
  PI_WORK_UI_TOOL_NAME,
} from "@/lib/shared/pi-work-ui-tool-types";

const validProgram = [
  'rows = Table(columns = ["Name", "Score"], rows = [["Ada", 99]])',
  'root = Stack([TextContent("Leaderboard", size = "large"), rows])',
].join("\n");

type Params = Parameters<typeof piWorkUiTool.execute>[1];

const run = async (params: Params) =>
  piWorkUiTool.execute("call-1", params, undefined, undefined, {} as never);

const textOf = (result: { content: unknown }): string =>
  (result.content as Array<{ type: string; text?: string }>).map((part) => part.text ?? "").join("");

describe("pi-work_ui identity", () => {
  it("is named like the other pi-work tools", () => {
    expect(piWorkUiTool.name).toBe("pi-work_ui");
    expect(PI_WORK_UI_TOOL_NAME).toBe("pi-work_ui");
  });

  it("declares the four actions and their arguments in the parameter schema", () => {
    const schema = piWorkUiTool.parameters as {
      properties: Record<string, { anyOf?: Array<{ const?: string }> }>;
    };
    const actions = (schema.properties.action.anyOf ?? []).map((entry) => entry.const);

    expect(actions).toEqual(["list", "search", "get_schema", "render"]);
    expect(Object.keys(schema.properties).sort()).toEqual(["action", "names", "query", "ui"]);
  });
});

describe("pi-work_ui list", () => {
  it("returns every component grouped, without echoing the schema", async () => {
    const text = textOf(await run({ action: PI_WORK_UI_LIST_ACTION }));

    expect(text).toContain(`${PI_WORK_UI_COMPONENT_COUNT} components`);
    expect(text).toContain("BarChart");
    expect(text).toContain("Table");
    expect(text).not.toContain("###");
    expect(text.length).toBeLessThan(4000);
  });
});

describe("pi-work_ui search", () => {
  it("finds components by an English keyword and by a Chinese one", async () => {
    const english = textOf(await run({ action: PI_WORK_UI_SEARCH_ACTION, query: "chart" }));
    const chinese = textOf(await run({ action: PI_WORK_UI_SEARCH_ACTION, query: "图表" }));

    expect(english).toMatch(/BarChart|LineChart/);
    expect(chinese).toMatch(/Chart/);
    expect(chinese).not.toMatch(/No components match/);
  });

  it("asks for a keyword when the query is missing", async () => {
    const text = textOf(await run({ action: PI_WORK_UI_SEARCH_ACTION }));

    expect(text).toMatch(/query/i);
    expect(text).toMatch(/keyword/i);
  });
});

describe("pi-work_ui get_schema", () => {
  it("returns the requested signatures in one call", async () => {
    const text = textOf(
      await run({ action: PI_WORK_UI_GET_SCHEMA_ACTION, names: ["Table", "BarChart"] }),
    );

    expect(text).toContain("### Table");
    expect(text).toContain("### BarChart");
  });

  it("drops names past the batch limit and says which ones", async () => {
    const names = PI_WORK_UI_CATALOG_COMPONENTS.slice(0, PI_WORK_UI_SCHEMA_NAME_LIMIT + 1).map(
      (component) => component.name,
    );
    const text = textOf(await run({ action: PI_WORK_UI_GET_SCHEMA_ACTION, names }));

    expect(text).toContain(`### ${names[0]}`);
    expect(text).not.toContain(`### ${names[PI_WORK_UI_SCHEMA_NAME_LIMIT]}`);
    expect(text).toMatch(/dropped/i);
  });
});

describe("pi-work_ui render", () => {
  it("accepts a valid program with a one-line confirmation and no program echo", async () => {
    const result = await run({ action: PI_WORK_UI_RENDER_ACTION, ui: validProgram });
    const text = textOf(result);

    expect(result.isError).toBeFalsy();
    expect(text).toContain(String(Buffer.byteLength(validProgram, "utf8")));
    expect(text).toMatch(/accepted/i);
    expect(text).not.toContain("Leaderboard");
    expect(text.split("\n").length).toBe(1);
  });

  it("returns an unknown component as a tool error naming what to try instead", async () => {
    const result = await run({ action: PI_WORK_UI_RENDER_ACTION, ui: 'root = Stack([PieChat("营收")])' });
    const text = textOf(result);

    expect(result.isError).toBe(true);
    expect(text).toContain("Error:");
    expect(text).toContain("PieChat");
    expect(text).toMatch(/PieChart/);
  });

  it("returns a missing root as a tool error", async () => {
    const result = await run({ action: PI_WORK_UI_RENDER_ACTION, ui: 'rows = Table(columns = ["a"], rows = [["b"]])' });
    const text = textOf(result);

    expect(result.isError).toBe(true);
    expect(text).toMatch(/root/i);
  });

  it("refuses a program past 16 KiB", async () => {
    const padding = "a".repeat(17 * 1024);
    const result = await run({
      action: PI_WORK_UI_RENDER_ACTION,
      ui: `root = Stack([TextContent("${padding}")])`,
    });
    const text = textOf(result);

    expect(result.isError).toBe(true);
    expect(text).toContain("16384");
  });

  it("asks for the program when ui is missing", async () => {
    const result = await run({ action: PI_WORK_UI_RENDER_ACTION });
    const text = textOf(result);

    expect(result.isError).toBe(true);
    expect(text).toContain("ui");
  });
});
