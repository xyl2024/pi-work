import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ModelTable, type ModelTableItem } from "@/components/settings/models-config/ModelTable";
import { modelIconsFromModelsJson } from "@/lib/shared/models-config";

function render(items: ModelTableItem[], modelIcons?: Record<string, string>): string {
  return renderToStaticMarkup(createElement(I18nProvider, null, createElement(ModelTable, { items, modelIcons })));
}

describe("model table row", () => {
  it("is not clickable when the item only offers an edit action", () => {
    const html = render(createElementItems({ onEdit: vi.fn() }));

    expect(html).not.toContain("data-clickable");
    expect(html).not.toContain("tabindex");
    expect(html).toContain('aria-label="Edit"');
  });

  it("keeps clickable rows when the item offers an open action", () => {
    const html = render(createElementItems({ onOpen: vi.fn() }));

    expect(html).toContain('data-clickable="true"');
    expect(html).toContain('tabindex="0"');
  });

  it("merges the input and output price into one column", () => {
    const html = render(createElementItems({}));

    expect(html).toContain("Input / Output");
    expect(html.match(/\$\/M/g)).toHaveLength(1);
  });

  it("puts the provider icon in front of the model name", () => {
    const html = render([{ key: "m", provider: "openai", model: { id: "m-1", name: "Model" } }]);

    expect(html).toContain("<title>OpenAI</title>");
    expect(html.indexOf("<title>OpenAI</title>")).toBeLessThan(html.indexOf(">Model</span>"));
  });

  it("prefers the explicit model icon from models.json", () => {
    const html = render([{ key: "m", provider: "openai", model: { id: "m-1", name: "Model" } }], {
      "openai:m-1": "deepseek",
    });

    expect(html).toContain("<title>DeepSeek</title>");
    expect(html).not.toContain("<title>OpenAI</title>");
  });

  it("falls back to the gear icon when no provider icon matches", () => {
    const html = render([{ key: "m", provider: "unbranded-provider", model: { id: "m-1", name: "Model" } }]);

    expect(html).toContain('x="4" y="4"');
  });

  it("keeps a model icon scoped to the provider that configured it", () => {
    const modelIcons = modelIconsFromModelsJson({
      providers: {
        "other-provider": { models: [{ id: "shared-model", icon: "deepseek" }] },
        "inheriting-provider": { icon: "opencode-go", models: [{ id: "shared-model" }] },
      },
    });
    const html = render(
      [{ key: "m", provider: "inheriting-provider", model: { id: "shared-model", name: "Shared Model" } }],
      modelIcons,
    );

    expect(html).toContain("<title>opencode</title>");
    expect(html).not.toContain("<title>DeepSeek</title>");
  });
});

function createElementItems(handlers: Partial<ModelTableItem>): ModelTableItem[] {
  return [{ key: "m", model: { id: "m-1", name: "Model" }, ...handlers }];
}
