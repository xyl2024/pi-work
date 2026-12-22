import { describe, expect, it } from "vitest";
import {
  buildModelRetryEntryData,
  groupLiveModelRetries,
  groupModelRetries,
  isModelRetryEntryData,
  type ModelRetry,
} from "@/lib/shared/model-retry";

const retry = (entryId: string, attempt: number, beforeMessageEntryId?: string): ModelRetry => ({
  entryId,
  attempt,
  maxAttempts: 3,
  delayMs: 1000,
  errorMessage: "rate limited",
  beforeMessageEntryId,
});

describe("model retry entry data", () => {
  it("accepts a built payload and rejects malformed ones", () => {
    const data = buildModelRetryEntryData({ attempt: 1, maxAttempts: 3, delayMs: 500, errorMessage: "boom" });
    expect(isModelRetryEntryData(data)).toBe(true);
    expect(isModelRetryEntryData({ ...data, version: 2 })).toBe(false);
    expect(isModelRetryEntryData({ ...data, attempt: 0 })).toBe(false);
    expect(isModelRetryEntryData({ ...data, maxAttempts: 1.5 })).toBe(false);
    expect(isModelRetryEntryData({ ...data, delayMs: -1 })).toBe(false);
    expect(isModelRetryEntryData({ ...data, errorMessage: null })).toBe(false);
    expect(isModelRetryEntryData(null)).toBe(false);
  });
});

describe("model retry chains", () => {
  it("groups consecutive attempts sharing one anchor and keeps the latest", () => {
    const chains = groupModelRetries([retry("r1", 1, "e3"), retry("r2", 2, "e3"), retry("r3", 1, "e5")]);
    expect(chains).toHaveLength(2);
    expect(chains[0]).toMatchObject({ id: "r1", latest: { entryId: "r2", attempt: 2 } });
    expect(chains[0].attempts).toHaveLength(2);
    expect(chains[1]).toMatchObject({ id: "r3", latest: { entryId: "r3", attempt: 1 } });
  });

  it("keeps attempts anchored at different messages apart", () => {
    const chains = groupModelRetries([retry("r1", 1, "e3"), retry("r2", 1, "e5")]);
    expect(chains.map((chain) => chain.id)).toEqual(["r1", "r2"]);
  });

  it("groups live retries by message index and carries the latest settled flag", () => {
    const chains = groupLiveModelRetries([
      { retry: retry("r1", 1), beforeMessageIndex: 2, settled: true },
      { retry: retry("r2", 2), beforeMessageIndex: 2, settled: false },
      { retry: retry("r3", 1), beforeMessageIndex: 4, settled: false },
    ]);
    expect(chains).toHaveLength(2);
    expect(chains[0]).toMatchObject({ id: "r1", retry: { entryId: "r2", attempt: 2 }, settled: false });
    expect(chains[1]).toMatchObject({ id: "r3", beforeMessageIndex: 4, settled: false });
  });
});
