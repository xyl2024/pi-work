import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_NAMES,
  platformCapabilitySummaryLine,
  type PiWorkCallResult,
  type PlatformCapability,
  type PlatformCapabilityName,
} from "./platform-capabilities";

export const SEARCH_ACTION = "search";

const DEFAULT_SEARCH_LIMIT = 5;
const MAX_SEARCH_LIMIT = 50;

interface RankedMatch {
  name: PlatformCapabilityName;
  tier: number;
}

export function tokenizeQuery(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0);
}

function searchableText(capability: PlatformCapability): string {
  return [capability.keywords.join(" "), capability.guidelines.join(" "), JSON.stringify(capability.parameters)]
    .join(" ")
    .toLowerCase();
}

function matchTier(name: PlatformCapabilityName, tokens: string[]): number | null {
  const capability = PLATFORM_CAPABILITIES[name];
  const capacityName = name.toLowerCase();
  const summary = capability.summary.toLowerCase();
  const rest = searchableText(capability);
  let tier: number | null = null;
  for (const token of tokens) {
    if (capacityName.includes(token)) tier = 0;
    else if (summary.includes(token)) tier = Math.min(tier ?? 1, 1);
    else if (rest.includes(token)) tier = Math.min(tier ?? 2, 2);
  }
  return tier;
}

function rankMatches(tokens: string[]): RankedMatch[] {
  const ranked: RankedMatch[] = [];
  for (const name of PLATFORM_CAPABILITY_NAMES) {
    const tier = matchTier(name, tokens);
    if (tier !== null) ranked.push({ name, tier });
  }
  return ranked.sort((left, right) => left.tier - right.tier);
}

function entryText(name: PlatformCapabilityName): string {
  const capability = PLATFORM_CAPABILITIES[name];
  const lines = [platformCapabilitySummaryLine(name), `parameters: ${JSON.stringify(capability.parameters)}`];
  if (capability.guidelines.length > 0) lines.push(["guidelines:", ...capability.guidelines.map((line) => `- ${line}`)].join("\n"));
  return lines.join("\n");
}

function detailsOf(query: string, names: PlatformCapabilityName[]) {
  return {
    action: SEARCH_ACTION as "search",
    query,
    matches: names.map((name) => ({ name, summary: PLATFORM_CAPABILITIES[name].summary })),
  };
}

function textResult(text: string, query: string, names: PlatformCapabilityName[]): PiWorkCallResult {
  return { content: [{ type: "text", text }], details: detailsOf(query, names) };
}

function catalogText(query: string): PiWorkCallResult {
  const text = [
    `Pi Work platform capabilities (${PLATFORM_CAPABILITY_NAMES.length}), each with a one-line summary:`,
    ...PLATFORM_CAPABILITY_NAMES.map(platformCapabilitySummaryLine),
    "Search with a query to see a capability's parameter schema and usage rules.",
  ].join("\n");
  return textResult(text, query, PLATFORM_CAPABILITY_NAMES);
}

function emptyResult(query: string): PiWorkCallResult {
  const text = [
    `No platform capability matches "${query}".`,
    `Known capabilities: ${PLATFORM_CAPABILITY_NAMES.join(", ")}.`,
    "Search for one of these names, or search with no query to read their summaries.",
  ].join("\n");
  return textResult(text, query, []);
}

export function searchPlatformCapabilities(query: string | undefined, limit: number | undefined): PiWorkCallResult {
  const trimmed = (query ?? "").trim();
  const tokens = tokenizeQuery(trimmed);
  if (tokens.length === 0) return catalogText("");

  const ranked = rankMatches(tokens);
  const matchedNames = ranked.map((match) => match.name);
  if (matchedNames.length === 0) return emptyResult(trimmed);

  const shown = Math.min(Math.max(limit ?? DEFAULT_SEARCH_LIMIT, 1), MAX_SEARCH_LIMIT);
  const visible = matchedNames.slice(0, shown);
  const lines = visible.map(entryText);
  if (matchedNames.length > visible.length) {
    lines.push(`Showing ${visible.length} of ${matchedNames.length} matches; ${matchedNames.length - visible.length} more not shown — raise \`limit\` to see them.`);
  }
  lines.push("Run one with action 'call': pass its name and an `arguments` object that matches its parameter schema.");
  return textResult(lines.join("\n\n"), trimmed, visible);
}
