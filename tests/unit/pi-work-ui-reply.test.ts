import { describe, expect, it } from "vitest";
import { composePiWorkUiReply } from "@/lib/shared/pi-work-ui-reply";

const MARKER = "[pi-work-ui reply]";

describe("composing a visual reply", () => {
  it("sends the button label alone for a confirm or cancel", () => {
    expect(composePiWorkUiReply({ actionLabel: "Confirm" })).toBe(`${MARKER}\nConfirm`);
    expect(composePiWorkUiReply({ actionLabel: "Cancel" })).toBe(`${MARKER}\nCancel`);
  });

  it("puts every field on its own line and the button label last", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Continue",
      formState: { plan: { value: "Pro", componentType: "RadioGroup" } },
    });

    expect(text).toBe(`${MARKER}\nplan: Pro\nContinue`);
  });

  it("reads a checked label set as a comma separated list", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Continue",
      formState: {
        features: { value: { audit: true, sso: false, export: true }, componentType: "CheckBoxGroup" },
      },
    });

    expect(text).toBe(`${MARKER}\nfeatures: audit, export\nContinue`);
  });

  it("reads a free text answer on one line", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Continue",
      formState: { note: { value: "  first line\nsecond line  ", componentType: "TextArea" } },
    });

    expect(text).toBe(`${MARKER}\nnote: first line second line\nContinue`);
  });

  it("drops empty answers", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Continue",
      formState: {
        blank: { value: "   ", componentType: "Input" },
        missing: { value: null },
        tags: { value: [] },
        plan: { value: "Pro", componentType: "RadioGroup" },
      },
    });

    expect(text).toBe(`${MARKER}\nplan: Pro\nContinue`);
  });

  it("flattens a named form into its fields", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Book",
      formState: {
        booking: {
          seats: { value: 3, componentType: "Slider" },
          date: { value: "2026-01-02", componentType: "DatePicker" },
        },
      },
    });

    expect(text).toBe(`${MARKER}\ndate: 2026-01-02\nseats: 3\nBook`);
  });

  it("keeps field order stable and skips reactive bindings", () => {
    const text = composePiWorkUiReply({
      actionLabel: "Continue",
      formState: {
        zone: { value: "eu-west", componentType: "Select" },
        $picked: "eu-west",
        amount: { value: 12, componentType: "Input" },
      },
    });

    expect(text).toBe(`${MARKER}\namount: 12\nzone: eu-west\nContinue`);
  });

  it("sends only the marker when there is nothing to say", () => {
    expect(composePiWorkUiReply({})).toBe(MARKER);
    expect(composePiWorkUiReply({ formState: {} })).toBe(MARKER);
  });
});
