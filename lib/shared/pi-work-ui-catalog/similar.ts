import { PI_WORK_UI_CATALOG_COMPONENTS } from "./catalog.generated";

function editDistance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + cost);
      diagonal = above;
    }
  }
  return previous[b.length];
}

function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "");
}

function sharedWordScore(left: string, right: string): number {
  const leftWords = new Set(words(left));
  const rightWords = new Set(words(right));
  if (leftWords.size === 0 || rightWords.size === 0) return 0;
  const shared = [...leftWords].filter((word) => rightWords.has(word)).length;
  return shared / Math.max(leftWords.size, rightWords.size);
}

function similarity(left: string, right: string): number {
  const longest = Math.max(left.length, right.length);
  const spelling = longest === 0 ? 1 : 1 - editDistance(left.toLowerCase(), right.toLowerCase()) / longest;
  return Math.max(spelling, sharedWordScore(left, right));
}

export function similarPiWorkUiComponentNames(name: string): string[] {
  return PI_WORK_UI_CATALOG_COMPONENTS.map((component) => component.name)
    .map((candidate) => ({ candidate, score: similarity(name, candidate) }))
    .filter((entry) => entry.score >= 0.6)
    .sort((a, b) => b.score - a.score || a.candidate.localeCompare(b.candidate))
    .slice(0, 3)
    .map((entry) => entry.candidate);
}

export interface UnknownPiWorkUiComponent {
  name: string;
  suggestions: string[];
  message: string;
}

export function describeUnknownPiWorkUiComponent(name: string): UnknownPiWorkUiComponent {
  const suggestions = similarPiWorkUiComponentNames(name);
  const advice =
    suggestions.length > 0
      ? `Did you mean ${suggestions.join(" or ")}? Call get_schema on one of them before retrying.`
      : "Call search or list to find the right name, then retry.";
  return {
    name,
    suggestions,
    message: `Unknown component "${name}": it is not in the component library. ${advice}`,
  };
}
