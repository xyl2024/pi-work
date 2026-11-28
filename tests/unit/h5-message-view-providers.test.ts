import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { H5Providers } from "@/components/h5/H5Providers";
import { MessageView } from "@/components/chat/MessageView";
import { useToast } from "@/components/ui/Toast";
import type { AgentMessage } from "@/lib/shared/types";

const assistantMessage = {
  role: "assistant",
  timestamp: 1,
  content: [{ type: "text", text: "hello from h5" }],
} as unknown as AgentMessage;

function ToastProbe() {
  const toast = useToast();
  return createElement("span", null, typeof toast.show === "function" ? "toast-ready" : "toast-missing");
}

describe("h5 providers", () => {
  it("supplies the toast surface that message rendering depends on", () => {
    const html = renderToStaticMarkup(createElement(H5Providers, null, createElement(ToastProbe)));
    expect(html).toContain("toast-ready");
  });

  it("renders an assistant message inside the h5 provider stack", () => {
    const html = renderToStaticMarkup(
      createElement(H5Providers, null, createElement(MessageView, { message: assistantMessage })),
    );
    expect(html).toContain("hello from h5");
  });
});
