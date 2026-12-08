export const LONG_PRESS_DURATION_MS = 500;
export const LONG_PRESS_MOVE_TOLERANCE_PX = 12;

export const LONG_PRESS_EXEMPT_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [data-long-press-native]";

export type LongPressPhase = "idle" | "pending" | "fired" | "cancelled";

export interface LongPressState {
  phase: LongPressPhase;
  originX: number;
  originY: number;
  startedAt: number;
}

export type LongPressEvent =
  | { type: "start"; x: number; y: number; at: number }
  | { type: "move"; x: number; y: number }
  | { type: "tick"; at: number }
  | { type: "cancel" };

export function createLongPressState(): LongPressState {
  return { phase: "idle", originX: 0, originY: 0, startedAt: 0 };
}

export function reduceLongPress(state: LongPressState, event: LongPressEvent): LongPressState {
  switch (event.type) {
    case "start":
      return { phase: "pending", originX: event.x, originY: event.y, startedAt: event.at };
    case "move": {
      if (state.phase !== "pending") return state;
      const dx = event.x - state.originX;
      const dy = event.y - state.originY;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE_PX) {
        return { ...state, phase: "cancelled" };
      }
      return state;
    }
    case "tick": {
      if (state.phase !== "pending") return state;
      if (event.at - state.startedAt < LONG_PRESS_DURATION_MS) return state;
      return { ...state, phase: "fired" };
    }
    case "cancel":
      return state.phase === "pending" ? { ...state, phase: "cancelled" } : state;
  }
}
