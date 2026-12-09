"use client";

import { useSyncExternalStore } from "react";
import type { InstantSave, InstantSaveSnapshot } from "@/lib/client/instant-save";

export function useInstantSaveValue<V>(saver: InstantSave<V>): InstantSaveSnapshot<V> {
  return useSyncExternalStore(saver.subscribe, saver.getSnapshot, saver.getSnapshot);
}
