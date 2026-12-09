export interface JumpScrollTarget {
  row: HTMLElement | null;
  container: HTMLElement | null;
}

export function jumpScrollTop(row: HTMLElement, container: HTMLElement): number {
  return row.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
}

export function jumpScrollToRow(row: HTMLElement | null, container: HTMLElement | null): boolean {
  if (!row || !row.isConnected || !container) return false;
  container.scrollTo({ top: jumpScrollTop(row, container) - 20, behavior: "smooth" });
  return true;
}
