import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLoginPoll, LOGIN_POLL_MS, type LoginPollWriter } from "@/lib/client/login-poll";

interface State {
  active: boolean;
}

type Tick = (writer: LoginPollWriter<State>, isCurrent: () => boolean) => Promise<void>;

function writerOf(state: State): LoginPollWriter<State> {
  return {
    get: () => state,
    patch: (partial) => Object.assign(state, partial),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("login poll", () => {
  let state: State;
  let tick: ReturnType<typeof vi.fn<Tick>>;

  beforeEach(() => {
    vi.useFakeTimers();
    state = { active: false };
    tick = vi.fn<Tick>(async () => {});
  });

  it("never fires while nothing is polling", async () => {
    createLoginPoll<State>({ active: (current) => current.active, tick }).start(writerOf(state));

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS * 5);

    expect(tick).not.toHaveBeenCalled();
  });

  it("fires on the poll interval and reschedules itself", async () => {
    state.active = true;
    createLoginPoll<State>({ active: (current) => current.active, tick }).start(writerOf(state));

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS - 1);
    expect(tick).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(tick).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("stops on its own once the state says polling is over", async () => {
    state.active = true;
    const poll = createLoginPoll<State>({
      active: (current) => current.active,
      tick: async (writer, isCurrent) => {
        await tick(writer, isCurrent);
        writer.patch({ active: false });
      },
    });
    poll.start(writerOf(state));

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);
    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS * 5);

    expect(tick).toHaveBeenCalledTimes(1);
    expect(poll.running()).toBe(false);
  });

  it("keeps one timer even when scheduling again", async () => {
    state.active = true;
    const poll = createLoginPoll<State>({ active: (current) => current.active, tick });
    poll.start(writerOf(state));
    poll.schedule();
    poll.schedule();

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);

    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("tells a tick its response is stale after an invalidate", async () => {
    state.active = true;
    const seen: boolean[] = [];
    let settle: () => void = () => {};
    const poll = createLoginPoll<State>({
      active: (current) => current.active,
      tick: (_writer, isCurrent) =>
        new Promise<void>((resolve) => {
          settle = () => {
            seen.push(isCurrent());
            resolve();
          };
        }),
    });
    poll.start(writerOf(state));
    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);

    poll.invalidate();
    settle();
    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS * 5);

    expect(seen).toEqual([false]);
    expect(tick).not.toHaveBeenCalled();
  });

  it("hands out an epoch so a caller can drop its own stale results", () => {
    const poll = createLoginPoll<State>({ active: (current) => current.active, tick });

    const started = poll.invalidate();
    expect(poll.epoch()).toBe(started);
    expect(poll.invalidate()).toBe(started + 1);
    expect(poll.epoch()).toBe(started + 1);
  });

  it("stops for good and forgets its writer", async () => {
    state.active = true;
    const poll = createLoginPoll<State>({ active: (current) => current.active, tick });
    poll.start(writerOf(state));
    poll.stop();

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS * 5);
    expect(tick).not.toHaveBeenCalled();

    poll.schedule();
    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS * 5);
    expect(tick).not.toHaveBeenCalled();
  });

  it("keeps polling after a tick throws", async () => {
    state.active = true;
    tick.mockRejectedValue(new Error("HTTP 502"));
    const poll = createLoginPoll<State>({ active: (current) => current.active, tick });
    poll.start(writerOf(state));

    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);
    await vi.advanceTimersByTimeAsync(LOGIN_POLL_MS);

    expect(tick).toHaveBeenCalledTimes(2);
  });
});
