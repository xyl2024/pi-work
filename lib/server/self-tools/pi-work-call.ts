import { Type } from "typebox";
import { Compile } from "typebox/compile";
import type { TLocalizedValidationError } from "typebox/error";
import { defineTool, type ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { schedulerCapability, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import { channelActionDeps, type ChannelActionDeps } from "./channel-actions";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_CATALOG,
  PLATFORM_CAPABILITY_NAMES,
  type PiWorkCallDetails,
  type PiWorkCallErrorDetails,
  type PiWorkCallResult,
  type PlatformCapabilityName,
} from "./platform-capabilities";
import { SEARCH_ACTION, searchPlatformCapabilities } from "./platform-search";
import type { PiWorkCallTurn } from "./scheduled-task-proposals";

export type { PiWorkCallDetails } from "./platform-capabilities";
export type { PiWorkCallTurn } from "./scheduled-task-proposals";

export const PI_WORK_CALL_TOOL = "pi_work_call";

const CALL_ACTION = "call";

const PLATFORM_SELECTION_DESCRIPTION =
  "'search' lists the platform capabilities matching a query, with each match's parameter schema and usage rules. 'call' runs one capability by name, taking its parameters as `arguments`.";

const PlatformSelection = Type.Union([Type.Literal(SEARCH_ACTION), Type.Literal(CALL_ACTION)], {
  description: PLATFORM_SELECTION_DESCRIPTION,
});

export function readSessionTurn(ctx: { sessionManager?: ExtensionToolContext["sessionManager"] }): PiWorkCallTurn {
  const sessionManager = ctx.sessionManager;
  const sessionId = sessionManager?.getSessionId() ?? "";
  const entries = sessionManager?.getEntries() ?? [];
  const userMessageTimestamps: number[] = [];
  for (const entry of entries) {
    if (entry.type !== "message" || entry.message.role !== "user") continue;
    const at = Date.parse(entry.timestamp);
    if (Number.isFinite(at)) userMessageTimestamps.push(at);
  }
  return { sessionId, userMessageTimestamps: userMessageTimestamps.slice(-50) };
}

const PiWorkCallParams = Type.Object(
  {
    action: PlatformSelection,
    query: Type.Optional(
      Type.String({
        description:
          "search only: words describing what you want to do (case-insensitive). Omit it to list every platform capability with its summary.",
      }),
    ),
    limit: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 50,
        default: 5,
        description: "search only: how many matches to show (1-50, default 5).",
      }),
    ),
    name: Type.Optional(
      Type.String({
        description: `call only: the platform capability name, exactly as listed by '${SEARCH_ACTION}' or in this tool's description.`,
      }),
    ),
    arguments: Type.Optional(
      Type.Object(
        {},
        {
          additionalProperties: true,
          description:
            "call only: the parameters for that platform capability, shaped by its own schema. A capability rejects fields it does not declare.",
        },
      ),
    ),
  },
  { additionalProperties: false },
);

export interface PiWorkCallParamsInput {
  action: typeof SEARCH_ACTION | typeof CALL_ACTION;
  query?: string;
  limit?: number;
  name?: string;
  arguments?: unknown;
}

const CAPABILITY_VALIDATORS = new Map<PlatformCapabilityName, ReturnType<typeof Compile>>();

function capabilityValidator(name: PlatformCapabilityName): ReturnType<typeof Compile> {
  const cached = CAPABILITY_VALIDATORS.get(name);
  if (cached) return cached;
  const compiled = Compile(PLATFORM_CAPABILITIES[name].parameters);
  CAPABILITY_VALIDATORS.set(name, compiled);
  return compiled;
}

const UNKNOWN_CAPABILITY_CANDIDATES = 3;
const TOKEN_WEIGHT = 10;

function nameTokens(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function nameBigrams(value: string): Set<string> {
  const plain = value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const grams = new Set<string>();
  for (let at = 0; at + 1 < plain.length; at += 1) grams.add(plain.slice(at, at + 2));
  return grams;
}

function nameAffinity(input: string, candidate: string): number {
  const candidateTokens = new Set(nameTokens(candidate));
  const sharedTokens = new Set(nameTokens(input).filter((token) => candidateTokens.has(token))).size;
  const candidateBigrams = nameBigrams(candidate);
  const sharedBigrams = [...nameBigrams(input)].filter((gram) => candidateBigrams.has(gram)).length;
  return sharedTokens * TOKEN_WEIGHT + sharedBigrams;
}

function closestCapabilityNames(name: string): PlatformCapabilityName[] {
  return PLATFORM_CAPABILITY_NAMES.map((candidate) => ({ candidate, score: nameAffinity(name, candidate) }))
    .sort((left, right) => right.score - left.score || left.candidate.localeCompare(right.candidate))
    .slice(0, UNKNOWN_CAPABILITY_CANDIDATES)
    .map((entry) => entry.candidate);
}

function isPlatformCapabilityName(name: string): name is PlatformCapabilityName {
  return Object.prototype.hasOwnProperty.call(PLATFORM_CAPABILITIES, name);
}

function unknownCapabilityResult(name: string): PiWorkCallResult {
  const candidates = closestCapabilityNames(name);
  const details: PiWorkCallErrorDetails = { action: name, error: "unknown_capability", candidates };
  const text = [
    `Error [unknown_capability]: there is no platform capability named \`${name}\`.`,
    `Closest names: ${candidates.join(", ")}.`,
    `Call \`${SEARCH_ACTION}\` to get a capability's exact name and parameter shape, then execute it with \`{ action: "${CALL_ACTION}", name, arguments }\`.`,
  ].join(" ");
  return { content: [{ type: "text", text }], details, isError: true };
}

interface ArgumentFailure {
  path: string;
  message: string;
  unknownField?: string;
}

function argumentFailures(
  name: PlatformCapabilityName,
  errors: TLocalizedValidationError[],
): ArgumentFailure[] {
  const failures: ArgumentFailure[] = [];
  for (const error of errors) {
    if (error.keyword === "boolean") continue;
    if (error.keyword === "additionalProperties") {
      for (const field of error.params.additionalProperties) {
        failures.push({ path: `arguments.${field}`, message: `is not a parameter of ${name}`, unknownField: field });
      }
      continue;
    }
    const path = error.instancePath ? `arguments${error.instancePath.replace(/\//g, ".")}` : "arguments";
    if (error.keyword === "required") {
      for (const field of error.params.requiredProperties) {
        failures.push({ path: `${path}.${field}`, message: error.message });
      }
      continue;
    }
    failures.push({ path, message: error.message });
  }
  if (failures.length === 0) failures.push({ path: "arguments", message: "does not match the schema" });
  return failures;
}

function invalidArgumentsResult(name: PlatformCapabilityName, failures: ArgumentFailure[]): PiWorkCallResult {
  const details: PiWorkCallErrorDetails = {
    action: name,
    error: "invalid_arguments",
    failurePaths: failures.map((failure) => failure.path),
    unknownFields: failures.flatMap((failure) => (failure.unknownField ? [failure.unknownField] : [])),
  };
  const schema = JSON.stringify(PLATFORM_CAPABILITIES[name].parameters, null, 2);
  const text = [
    `Error [invalid_arguments]: \`arguments\` do not match the schema of \`${name}\`.`,
    ...failures.map((failure) => `- ${failure.path}: ${failure.message}`),
    "",
    `\`${name}\` accepts this JSON Schema:`,
    schema,
    "",
    `Call it again with \`arguments\` that match this schema; ${name} rejects fields it does not declare.`,
  ].join("\n");
  return { content: [{ type: "text", text }], details, isError: true };
}

interface PiWorkCallDependencies {
  scheduler: SchedulerCapability;
  turn: PiWorkCallTurn;
  channels: ChannelActionDeps;
}

async function callPlatformCapability(
  name: string,
  args: unknown,
  dependencies: PiWorkCallDependencies,
): Promise<PiWorkCallResult> {
  if (!isPlatformCapabilityName(name)) return unknownCapabilityResult(name);
  const candidate = args ?? {};
  const errors = capabilityValidator(name).Errors(candidate);
  if (errors.length > 0) return invalidArgumentsResult(name, argumentFailures(name, errors));
  return PLATFORM_CAPABILITIES[name].run(candidate as never, dependencies);
}

export async function runPiWorkCall(
  params: PiWorkCallParamsInput,
  scheduler: SchedulerCapability = schedulerCapability,
  turn: PiWorkCallTurn = { sessionId: "", userMessageTimestamps: [] },
  channels: ChannelActionDeps = channelActionDeps,
): Promise<PiWorkCallResult> {
  if (params.action === SEARCH_ACTION) return searchPlatformCapabilities(params.query, params.limit);
  return callPlatformCapability(params.name ?? "", params.arguments, { scheduler, turn, channels });
}

const DESCRIPTION_HEADER =
  "Pi Work platform capabilities. Search one for its parameter shape and rules; call it with `name` and `arguments`.";

const SEARCH_FIRST_GUIDELINE =
  "When you are unsure of a platform capability's parameter shape, call `search` first — the `invalid_arguments` error body repeats the correct schema.";

export const piWorkCallTool = defineTool<typeof PiWorkCallParams, PiWorkCallDetails>({
  name: PI_WORK_CALL_TOOL,
  label: "Pi Work Call",
  description: `${DESCRIPTION_HEADER}\n${PLATFORM_CAPABILITY_CATALOG}`,
  parameters: PiWorkCallParams,
  executionMode: "sequential",
  promptSnippet:
    "Pi Work platform capabilities: search one to read its parameter shape and usage rules, then call it with its name and `arguments`.",
  promptGuidelines: [SEARCH_FIRST_GUIDELINE],
  async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
    return runPiWorkCall(params, schedulerCapability, readSessionTurn(ctx ?? {}));
  },
});
