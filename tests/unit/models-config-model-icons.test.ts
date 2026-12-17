import { describe, expect, it } from "vitest";
import { modelIconsFromModelsJson } from "@/lib/shared/models-config";

describe("modelIconsFromModelsJson", () => {
  it("keys model icons by provider so same-named models cannot collide", () => {
    const icons = modelIconsFromModelsJson({
      providers: {
        acme: { icon: "openai", models: [{ id: "m-1", icon: "deepseek" }] },
        plain: { models: [{ id: "m-2" }] },
      },
    });

    expect(icons).toEqual({ acme: "openai", "acme:m-1": "deepseek" });
  });

  it("trims icon values and keeps the first provider icon per key", () => {
    const icons = modelIconsFromModelsJson({
      providers: {
        first: { icon: " openai ", models: [{ id: "shared", icon: "deepseek" }] },
        second: { icon: "google", models: [{ id: "shared", icon: "groq" }] },
      },
    });

    expect(icons).toEqual({
      first: "openai",
      second: "google",
      "first:shared": "deepseek",
      "second:shared": "groq",
    });
  });

  it("returns an empty map for a file without usable providers", () => {
    expect(modelIconsFromModelsJson(null)).toEqual({});
    expect(modelIconsFromModelsJson({})).toEqual({});
    expect(modelIconsFromModelsJson({ providers: { broken: { models: "nope" } } })).toEqual({});
    expect(modelIconsFromModelsJson({ providers: { broken: { models: [{ id: "", icon: "openai" }] } } })).toEqual({});
  });
});
