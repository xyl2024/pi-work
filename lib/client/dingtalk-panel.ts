"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import {
  fetchDingTalkStatus,
  startDingTalkLogin,
  startDingTalkLogout,
} from "./dingtalk-io";
import { errorMessage } from "@/lib/shared/error-message";
import type { DingTalkAuthSnapshot } from "@/lib/shared/dingtalk-auth";

export interface DingTalkViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  status: DingTalkAuthSnapshot | null;
  acting: boolean;
  actionError: string | null;
}

type DingTalkPage = { kind: "root" };

const ROOT_PAGE: DingTalkPage = { kind: "root" };

const INITIAL: DingTalkViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  status: null,
  acting: false,
  actionError: null,
};

let actionGeneration = 0;

const dingtalkAdapter: PanelViewAdapter<DingTalkViewState, DingTalkPage, void, string> = {
  kind: "dingtalk",
  initial: INITIAL,
  rootPage: ROOT_PAGE,
  loadPolicy: "on-open",
  key: () => "dingtalk",
  async load(_key, { patch, signal }) {
    patch({ loading: true, loadError: null });
    try {
      const status = await fetchDingTalkStatus(signal);
      patch({ loading: false, loaded: true, status });
    } catch (error) {
      patch({ loading: false, loaded: false, loadError: errorMessage(error) });
    }
  },
  release() {
    actionGeneration += 1;
  },
};

export const dingtalkPanel: PanelViewStore<DingTalkViewState, DingTalkPage, void> =
  createPanelViewStore(dingtalkAdapter);

export function openDingTalk(): void {
  dingtalkPanel.open();
}

export function reloadDingTalkStatus(): void {
  dingtalkPanel.reload();
}

export async function signInToDingTalk(): Promise<void> {
  await runDingTalkAction(startDingTalkLogin);
}

export async function signOutOfDingTalk(): Promise<void> {
  await runDingTalkAction(startDingTalkLogout);
}

export function useDingTalkPanel() {
  return dingtalkPanel.useSnapshot();
}

async function runDingTalkAction(action: () => Promise<void>): Promise<void> {
  const generation = actionGeneration + 1;
  actionGeneration = generation;
  dingtalkPanel.patch({ acting: true, actionError: null });
  try {
    await action();
  } catch (error) {
    if (!current(generation)) return;
    dingtalkPanel.patch({ acting: false, actionError: errorMessage(error) });
    return;
  }
  if (!current(generation)) return;
  dingtalkPanel.patch({ acting: false, actionError: null });
  dingtalkPanel.reload();
}

function current(generation: number): boolean {
  return generation === actionGeneration && !dingtalkPanel.isReleased();
}
