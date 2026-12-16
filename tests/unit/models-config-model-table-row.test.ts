import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ModelTable, type ModelTableItem } from "@/components/settings/models-config/ModelTable";

function render(items: ModelTableItem[]): string {
  return renderToStaticMarkup(createElement(I18nProvider, null, createElement(ModelTable, { items })));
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
});

function createElementItems(handlers: Partial<ModelTableItem>): ModelTableItem[] {
  return [{ key: "m", model: { id: "m-1", name: "Model" }, ...handlers }];
}
