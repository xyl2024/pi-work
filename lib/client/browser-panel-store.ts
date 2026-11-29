import { normalizeBrowserUrl } from "@/lib/shared/browser-url";

interface BrowserPanelMemory {
  draft: string;
  errorKey: string | null;
  loadedUrl: string | null;
  loadSeq: number;
}

let memory: BrowserPanelMemory = {
  draft: "",
  errorKey: null,
  loadedUrl: null,
  loadSeq: 0,
};

const listeners = new Set<() => void>();

function update(patch: Partial<BrowserPanelMemory>): void {
  memory = { ...memory, ...patch };
  for (const listener of listeners) listener();
}

export function getBrowserPanelMemory(): BrowserPanelMemory {
  return memory;
}

export function subscribeBrowserPanel(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadBrowserUrl(url: string): void {
  update({ loadedUrl: url, loadSeq: memory.loadSeq + 1, errorKey: null });
}

export function setBrowserPanelDraft(draft: string): void {
  update({ draft, errorKey: null });
}

export function submitBrowserPanelDraft(draft: string, baseUrl: string): void {
  const result = normalizeBrowserUrl(draft, baseUrl);
  if (!result.ok) {
    update({ draft, errorKey: result.errorKey });
    return;
  }
  update({ draft: result.url });
  loadBrowserUrl(result.url);
}
