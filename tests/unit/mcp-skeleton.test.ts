import { describe, expect, it } from "vitest";
import { toolArgsSkeleton } from "@/lib/shared/mcp-skeleton";

describe("toolArgsSkeleton", () => {
  it("prefills required string properties", () => {
    const schema = {
      type: "object",
      properties: { message: { type: "string" } },
      required: ["message"],
    };
    expect(toolArgsSkeleton(schema)).toBe(JSON.stringify({ message: "" }, null, 2));
  });

  it("prefills every property when required is absent", () => {
    const schema = {
      type: "object",
      properties: {
        name: { type: "string" },
        count: { type: "integer" },
        flag: { type: "boolean" },
      },
    };
    expect(toolArgsSkeleton(schema)).toBe(
      JSON.stringify({ name: "", count: 0, flag: false }, null, 2),
    );
  });

  it("skips optional properties when required lists them out", () => {
    const schema = {
      type: "object",
      properties: {
        message: { type: "string" },
        note: { type: "string" },
      },
      required: ["message"],
    };
    expect(toolArgsSkeleton(schema)).toBe(JSON.stringify({ message: "" }, null, 2));
  });

  it("produces an empty object for a schema with no properties", () => {
    expect(toolArgsSkeleton({ type: "object", properties: {} })).toBe("{}");
  });

  it("descends into nested objects and arrays", () => {
    const schema = {
      type: "object",
      properties: {
        filter: {
          type: "object",
          properties: { tags: { type: "array", items: { type: "string" } } },
          required: ["tags"],
        },
      },
      required: ["filter"],
    };
    expect(toolArgsSkeleton(schema)).toBe(
      JSON.stringify({ filter: { tags: [""] } }, null, 2),
    );
  });

  it("uses the first enum value", () => {
    const schema = {
      type: "object",
      properties: { level: { type: "string", enum: ["debug", "info"] } },
      required: ["level"],
    };
    expect(toolArgsSkeleton(schema)).toBe(JSON.stringify({ level: "debug" }, null, 2));
  });

  it("picks the first known branch of a union type", () => {
    const schema = {
      type: "object",
      properties: { value: { type: ["number", "string"] } },
      required: ["value"],
    };
    expect(toolArgsSkeleton(schema)).toBe(JSON.stringify({ value: 0 }, null, 2));
  });

  it("returns {} for a non-object schema", () => {
    expect(toolArgsSkeleton(null)).toBe("{}");
    expect(toolArgsSkeleton("nope")).toBe("{}");
  });
});
