import { describe, expect, it } from "vitest";
import { formatPiWorkUiRenderErrors, validatePiWorkUiProgram } from "@/lib/shared/pi-work-ui-catalog/validate";

describe("pi-work ui render validation", () => {
  it("accepts a program that parses, uses known components and defines root", () => {
    const program = [
      'header = CardHeader("Leaderboard", "Top scores")',
      'trend = LineChart(["Ada", "Bo"], [Series("Score", [99, 87])])',
      "root = Stack([header, trend])",
    ].join("\n");

    const result = validatePiWorkUiProgram(program);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects a program over 16 KiB with the size and the limit in the text", () => {
    const padding = "a".repeat(17 * 1024);
    const result = validatePiWorkUiProgram(`root = Stack([TextContent("${padding}")])`);

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("payload-too-large");
    expect(error.message).toContain("16384");
    expect(error.message).toContain(String(result.bytes));
    expect(error.message).toMatch(/compact|split/i);
  });

  it("counts bytes the way the transport does, not characters", () => {
    const short = validatePiWorkUiProgram(`root = Stack([TextContent("表格")])`);
    expect(short.bytes).toBe(Buffer.byteLength(`root = Stack([TextContent("表格")])`, "utf8"));
  });

  it("names the unknown component and the closest catalogue entries to try instead", () => {
    const result = validatePiWorkUiProgram(`root = Stack([PieChat("营收")])`);

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("unknown-component");
    expect(error.component).toBe("PieChat");
    expect(error.suggestions).toContain("PieChart");
    expect(error.message).toContain("PieChat");
    expect(error.message).toContain("PieChart");
  });

  it("finds near misses that differ by a suffix or a dropped letter", () => {
    const missingLetter = validatePiWorkUiProgram(`root = Stack([BarChat(labels = [])])`);
    expect(missingLetter.errors[0].suggestions).toContain("BarChart");

    const truncated = validatePiWorkUiProgram(`root = Stack([MetricIndicatorInl(value = 3)])`);
    expect(truncated.errors[0].suggestions).toContain("MetricIndicatorInline");
  });

  it("suggests a name built from the same words in another order", () => {
    const result = validatePiWorkUiProgram(`root = Stack([ChartBar(labels = [])])`);

    expect(result.errors[0].suggestions).toContain("BarChart");
    expect(result.errors[0].message).toContain("BarChart");
  });

  it("offers no suggestions when nothing in the catalogue is close", () => {
    const result = validatePiWorkUiProgram('root = Stack([Zzqq("c")])');

    expect(result.errors[0].suggestions).toEqual([]);
  });

  it("reports every distinct unknown component once, in source order", () => {
    const result = validatePiWorkUiProgram('root = Stack([PieChat("a"), PieChat("b"), Zzqq("c")])');

    expect(result.errors.map((error) => error.component)).toEqual(["PieChat", "Zzqq"]);
    expect(result.errors[1].message).toContain("list");
  });

  it("asks for a root statement when the program renders nothing", () => {
    const result = validatePiWorkUiProgram('header = CardHeader("hi")');

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("missing-root");
    expect(error.message).toContain("root = ");
    expect(error.message).toContain("Stack");
  });

  it("asks for a component when root evaluates to a plain value", () => {
    const result = validatePiWorkUiProgram("root = 42");

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].kind).toBe("missing-root");
    expect(result.errors[0].message).toContain("component call");
  });

  it("rejects a program whose brackets never close, naming the missing closers", () => {
    const result = validatePiWorkUiProgram('root = Stack([TextContent("hi", PieChat(');

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("syntax");
    expect(error.line).toBe(1);
    expect(error.message).toContain(")");
  });

  it("rejects an unterminated string literal", () => {
    const result = validatePiWorkUiProgram('root = Stack([TextContent("hi)])\n');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].kind).toBe("syntax");
    expect(result.errors[0].message.toLowerCase()).toContain("string");
  });

  it("rejects a line that is not a statement, quoting the line and its number", () => {
    const program = ['root = Stack([TextContent("hi")])', "chart: BarChart"].join("\n");
    const result = validatePiWorkUiProgram(program);

    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("syntax");
    expect(error.line).toBe(2);
    expect(error.message).toContain("chart: BarChart");
    expect(error.message).toContain("name = Component(...)");
  });

  it("rejects a statement that does not parse into an expression", () => {
    const result = validatePiWorkUiProgram('root = = Stack([TextContent("hi")])');

    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].kind).toBe("syntax");
    expect(result.errors[0].line).toBe(1);
    expect(result.errors[0].message).toContain("root");
  });

  it("rejects props passed by name and shows the positional call to write instead", () => {
    const program = [
      "root = Stack([header])",
      'header = CardHeader(title = "Leaderboard", subtitle = "Top scores")',
    ].join("\n");
    const result = validatePiWorkUiProgram(program);

    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(1);
    const [error] = result.errors;
    expect(error.kind).toBe("named-arguments");
    expect(error.component).toBe("CardHeader");
    expect(error.line).toBe(2);
    expect(error.message).toContain("CardHeader(title, subtitle)");
    expect(error.message).toContain("position");
  });

  it("rejects named props nested inside a component or an array", () => {
    const program = ["root = Stack([overview])", 'overview = OverviewCardBlock(items = [Text(value = "32")])'].join(
      "\n",
    );
    const result = validatePiWorkUiProgram(program);

    expect(result.errors.map((error) => error.component)).toEqual(["OverviewCardBlock", "Text"]);
    expect(result.errors.every((error) => error.kind === "named-arguments")).toBe(true);
  });

  it("keeps accepting a bare reference as a positional argument", () => {
    const program = ['header = CardHeader("hi")', "root = Stack([header])"].join("\n");

    expect(validatePiWorkUiProgram(program).errors).toEqual([]);
  });

  it("reports syntax errors alone so the fix list stays short", () => {
    const result = validatePiWorkUiProgram('root = Stack([PieChat("x")');

    expect(result.errors.map((error) => error.kind)).toEqual(["syntax"]);
  });

  it("accepts blank lines and statements spread over several lines", () => {
    const program = [
      "",
      "trend = LineChart(",
      '  ["Ada", "Bo"],',
      '  [Series("Score", [99, 87])]',
      ")",
      "",
      'root = Stack([CardHeader("hi"), trend])',
      "",
    ].join("\n");

    expect(validatePiWorkUiProgram(program).errors).toEqual([]);
  });

  it("reports an unknown component once even when several statements use it", () => {
    const program = ['left = PieChat("a")', 'right = PieChat("b")', "root = Stack([left, right])"].join("\n");

    expect(validatePiWorkUiProgram(program).errors).toHaveLength(1);
  });

  it("treats an empty program as a missing root", () => {
    expect(validatePiWorkUiProgram("").errors.map((error) => error.kind)).toEqual(["missing-root"]);
  });

  it("formats the errors as one paragraph per problem for the model to read", () => {
    const result = validatePiWorkUiProgram('root = Stack([PieChat("a"), Tabel()])');
    const text = formatPiWorkUiRenderErrors(result.errors);

    expect(text.split("\n")).toHaveLength(2);
    expect(text).toContain("PieChat");
    expect(text).toContain("Tabel");
    expect(text).not.toContain("    at ");
    expect(formatPiWorkUiRenderErrors([])).toBe("");
  });
});
