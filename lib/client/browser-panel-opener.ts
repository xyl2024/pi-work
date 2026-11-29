let loader: ((url: string) => void) | null = null;

export function setBrowserPanelLoader(next: ((url: string) => void) | null): void {
  loader = next;
}

export function browserPanelAvailable(): boolean {
  return loader !== null;
}

export function openInBrowserPanel(url: string): void {
  loader?.(url);
}
