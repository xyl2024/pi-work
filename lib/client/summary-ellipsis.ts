export function fitStartEllipsis(text: string, available: number, measure: (value: string) => number): string {
  if (available <= 0 || measure(text) <= available) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(`…${text.slice(-mid)}`) <= available) low = mid;
    else high = mid - 1;
  }
  return low === 0 ? "…" : `…${text.slice(-low)}`;
}
