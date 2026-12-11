// @vitest-environment jsdom

import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/hooks/useI18n";
import { ChannelActivityFeed } from "@/components/channels/ChannelActivityFeed";
import type { ChannelActivity } from "@/lib/shared/channels/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

async function render(activity: ChannelActivity[]): Promise<string> {
  const element: ReactElement = createElement(ChannelActivityFeed, { activity });
  await act(async () => {
    root.render(createElement(I18nProvider, null, element));
  });
  return container.textContent ?? "";
}

describe("ChannelActivityFeed", () => {
  it("shows the entries it is handed", async () => {
    const text = await render([
      { ts: "2024-01-01T10:20:30.000Z", kind: "message_received", text: "在吗", fromUserId: "alice" },
      { ts: "2024-01-01T10:20:31.000Z", kind: "agent_done", durationMs: 1500 },
    ]);

    expect(text).toContain("Recent activity");
    expect(text).toContain("Message received");
    expect(text).toContain("在吗");
    expect(text).toContain("alice");
    expect(text).toContain("Agent finished");
    expect(text).toContain("1.5s");
  });

  it("says so while there is nothing to show", async () => {
    expect(await render([])).toContain("No activity yet");
  });
});
