import { Compile } from "typebox/compile";
import type { TLocalizedValidationError } from "typebox/error";
import { defineTool, type ExtensionToolContext, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { schedulerCapability, type SchedulerCapability } from "@/lib/server/scheduler/capability";
import { channelActionDeps, type ChannelActionDeps } from "./channel-actions";
import { dingtalkActionDeps, type DingtalkActionDeps } from "./dingtalk-actions";
import { nameAffinity } from "./capability-name-match";
import type { PiWorkTurn } from "./scheduled-task-changes";
import {
  PLATFORM_CAPABILITIES,
  PLATFORM_CAPABILITY_NAMES,
  type PiWorkToolDetails,
  type PiWorkToolErrorDetails,
  type PiWorkToolResult,
  type PlatformCapability,
  type PlatformCapabilityName,
} from "./platform-capabilities";

export const PI_WORK_TOOL_PREFIX = "pi_work_";

export function piWorkToolName(name: PlatformCapabilityName): string {
  return `${PI_WORK_TOOL_PREFIX}${name}`;
}

export function readSessionTurn(ctx: { sessionManager?: ExtensionToolContext["sessionManager"] }): PiWorkTurn {
  return { sessionId: ctx.sessionManager?.getSessionId() ?? "" };
}

export interface PiWorkToolDeps {
  scheduler: SchedulerCapability;
  turn: PiWorkTurn;
  channels: ChannelActionDeps;
  dingtalk: DingtalkActionDeps;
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

function closestCapabilityNames(name: string): PlatformCapabilityName[] {
  return PLATFORM_CAPABILITY_NAMES.map((candidate) => ({ candidate, score: nameAffinity(name, candidate) }))
    .sort((left, right) => right.score - left.score || left.candidate.localeCompare(right.candidate))
    .slice(0, UNKNOWN_CAPABILITY_CANDIDATES)
    .map((entry) => entry.candidate);
}

function isPlatformCapabilityName(name: string): name is PlatformCapabilityName {
  return Object.prototype.hasOwnProperty.call(PLATFORM_CAPABILITIES, name);
}

function unknownCapabilityResult(name: string): PiWorkToolResult {
  const candidates = closestCapabilityNames(name);
  const details: PiWorkToolErrorDetails = { capability: name, error: "unknown_capability", candidates };
  const text = [
    `Error [unknown_capability]: there is no platform capability named \`${name}\`.`,
    `Closest names: ${candidates.join(", ")}.`,
    "Search for the tool you need with `tool_search`.",
  ].join(" ");
  return { content: [{ type: "text", text }], details, isError: true };
}

interface ArgumentFailure {
  path: string;
  message: string;
  unknownField?: string;
}

function fieldNameOf(instancePath: string): string {
  const segments = instancePath.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? "";
}

function dottedPath(instancePath: string): string {
  return instancePath.replace(/^\//, "").replace(/\//g, ".");
}

function argumentFailures(name: PlatformCapabilityName, errors: TLocalizedValidationError[]): ArgumentFailure[] {
  const failures: ArgumentFailure[] = [];
  for (const error of errors) {
    const path = error.instancePath ? dottedPath(error.instancePath) : "parameters";
    if (error.keyword === "boolean") {
      failures.push({ path, message: `is not a parameter of ${name}`, unknownField: fieldNameOf(error.instancePath) });
      continue;
    }
    if (error.keyword === "additionalProperties") {
      for (const field of error.params.additionalProperties) {
        failures.push({
          path: path === "parameters" ? field : `${path}.${field}`,
          message: `is not a parameter of ${name}`,
          unknownField: field,
        });
      }
      continue;
    }
    if (error.keyword === "required") {
      for (const field of error.params.requiredProperties) {
        failures.push({ path: path === "parameters" ? field : `${path}.${field}`, message: error.message });
      }
      continue;
    }
    failures.push({ path, message: error.message });
  }
  const seen = new Set<string>();
  return failures.filter((failure) => {
    const key = `${failure.path}\u0000${failure.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function invalidArgumentsResult(name: PlatformCapabilityName, failures: ArgumentFailure[]): PiWorkToolResult {
  const details: PiWorkToolErrorDetails = {
    capability: name,
    error: "invalid_arguments",
    failurePaths: failures.map((failure) => failure.path),
    unknownFields: failures.flatMap((failure) => (failure.unknownField ? [failure.unknownField] : [])),
  };
  const toolName = piWorkToolName(name);
  const schema = JSON.stringify(PLATFORM_CAPABILITIES[name].parameters, null, 2);
  const text = [
    `Error [invalid_arguments]: arguments do not match the schema of \`${toolName}\`.`,
    ...failures.map((failure) => `- ${failure.path}: ${failure.message}`),
    "",
    `\`${toolName}\` accepts this JSON Schema:`,
    schema,
    "",
    `Call \`${toolName}\` again with arguments that match this schema; it rejects fields it does not declare.`,
  ].join("\n");
  return { content: [{ type: "text", text }], details, isError: true };
}

export async function runPiWorkTool(
  name: string,
  args: unknown,
  deps: Partial<PiWorkToolDeps> = {},
): Promise<PiWorkToolResult> {
  if (!isPlatformCapabilityName(name)) return unknownCapabilityResult(name);
  const candidate = args ?? {};
  const errors = capabilityValidator(name).Errors(candidate);
  if (errors.length > 0) return invalidArgumentsResult(name, argumentFailures(name, errors));
  return PLATFORM_CAPABILITIES[name].run(candidate, {
    scheduler: deps.scheduler ?? schedulerCapability,
    turn: deps.turn ?? { sessionId: "" },
    channels: deps.channels ?? channelActionDeps,
    dingtalk: deps.dingtalk ?? dingtalkActionDeps,
  });
}

function toolDescription(name: PlatformCapabilityName, capability: PlatformCapability): string {
  return [
    `Pi Work platform capability \`${piWorkToolName(name)}\`: ${capability.summary}.`,
    `Search terms: ${capability.keywords.join(", ")}.`,
  ].join("\n");
}

function buildPiWorkTool(name: PlatformCapabilityName): ToolDefinition {
  const capability = PLATFORM_CAPABILITIES[name];
  return defineTool({
    name: piWorkToolName(name),
    label: `Pi Work ${name}`,
    description: toolDescription(name, capability),
    promptSnippet: capability.summary,
    promptGuidelines: [...capability.guidelines],
    parameters: capability.parameters,
    exposure: "deferred",
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return runPiWorkTool(name, params, { turn: readSessionTurn(ctx ?? {}) });
    },
  }) as ToolDefinition;
}

export const piWorkTools: ToolDefinition[] = PLATFORM_CAPABILITY_NAMES.map(buildPiWorkTool);

export type { PiWorkToolDetails, PiWorkToolErrorDetails, PiWorkToolResult, PlatformCapabilityName };
