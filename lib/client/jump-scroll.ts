export interface JumpScrollTarget {
  row: HTMLElement | null;
  container: HTMLElement | null;
}

export const JUMP_SCROLL_LANDING_OFFSET_PX = 20;
export const JUMP_SCROLL_LANDING_TOLERANCE_PX = 4;

export function jumpScrollTop(row: HTMLElement, container: HTMLElement): number {
  return row.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
}

function landingScrollTop(row: HTMLElement, container: HTMLElement): number {
  const target = jumpScrollTop(row, container) - JUMP_SCROLL_LANDING_OFFSET_PX;
  const max = Math.max(0, container.scrollHeight - container.clientHeight);
  return Math.max(0, Math.min(max, target));
}

export function isAtJumpLanding(row: HTMLElement | null, container: HTMLElement | null): boolean {
  if (!row || !container) return false;
  return Math.abs(landingScrollTop(row, container) - container.scrollTop) <= JUMP_SCROLL_LANDING_TOLERANCE_PX;
}

export function jumpScrollToRow(row: HTMLElement | null, container: HTMLElement | null): boolean {
  if (!row || !row.isConnected || !container) return false;
  container.scrollTo({ top: landingScrollTop(row, container), behavior: "smooth" });
  return true;
}
