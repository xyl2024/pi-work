export const MODEL_RETRY_ENTRY_TYPE = "model_retry";

export interface ModelRetryEntryData {
  version: 1;
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function isModelRetryEntryData(value: unknown): value is ModelRetryEntryData {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  return (
    data.version === 1 &&
    isPositiveInteger(data.attempt) &&
    isPositiveInteger(data.maxAttempts) &&
    isNonNegativeInteger(data.delayMs) &&
    typeof data.errorMessage === "string"
  );
}

export function buildModelRetryEntryData(input: {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
}): ModelRetryEntryData {
  return {
    version: 1,
    attempt: input.attempt,
    maxAttempts: input.maxAttempts,
    delayMs: input.delayMs,
    errorMessage: input.errorMessage,
  };
}

export interface ModelRetry {
  entryId: string;
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
  timestamp?: number;
  beforeMessageEntryId?: string;
}

export interface ModelRetryChain {
  id: string;
  attempts: readonly ModelRetry[];
  latest: ModelRetry;
}

export interface LiveModelRetry {
  retry: ModelRetry;
  beforeMessageIndex: number;
  settled: boolean;
}

export interface LiveModelRetryChain {
  id: string;
  retry: ModelRetry;
  beforeMessageIndex: number;
  settled: boolean;
}

export function groupModelRetries(records: readonly ModelRetry[]): ModelRetryChain[] {
  const groups: { anchor: string | undefined; attempts: ModelRetry[] }[] = [];
  for (const record of records) {
    const last = groups[groups.length - 1];
    if (last && last.anchor === record.beforeMessageEntryId) last.attempts.push(record);
    else groups.push({ anchor: record.beforeMessageEntryId, attempts: [record] });
  }
  return groups.map((group) => ({
    id: group.attempts[0].entryId,
    attempts: group.attempts,
    latest: group.attempts[group.attempts.length - 1],
  }));
}

export function groupLiveModelRetries(items: readonly LiveModelRetry[]): LiveModelRetryChain[] {
  const chains: LiveModelRetryChain[] = [];
  for (const item of items) {
    const last = chains[chains.length - 1];
    if (last && last.beforeMessageIndex === item.beforeMessageIndex) {
      chains[chains.length - 1] = { ...last, retry: item.retry, settled: item.settled };
    } else {
      chains.push({
        id: item.retry.entryId,
        retry: item.retry,
        beforeMessageIndex: item.beforeMessageIndex,
        settled: item.settled,
      });
    }
  }
  return chains;
}
