"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import {
  dingTalkActionFailure,
  fetchDingTalkProfiles,
  fetchDingTalkStatus,
  startDingTalkLogin,
  startDingTalkLogout,
  startDingTalkProfileSwitch,
} from "./dingtalk-io";
import { errorMessage } from "@/lib/shared/error-message";
import type { DingTalkAuthSnapshot, DingTalkProfileOverview } from "@/lib/shared/dingtalk-auth";

export interface DingTalkViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  status: DingTalkAuthSnapshot | null;
  profiles: DingTalkProfileOverview | null;
  acting: boolean;
  actionError: string | null;
  actionDetail: string | null;
}

type DingTalkPage = { kind: "root" };

const ROOT_PAGE: DingTalkPage = { kind: "root" };

const INITIAL: DingTalkViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  status: null,
  profiles: null,
  acting: false,
  actionError: null,
  actionDetail: null,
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
    let status: DingTalkAuthSnapshot;
    try {
      status = await fetchDingTalkStatus(signal);
    } catch (error) {
      patch({ loading: false, loaded: false, loadError: errorMessage(error) });
      return;
    }
    patch({ loading: false, loaded: true, status, profiles: null });
    if (status.phase !== "signed-in") return;
    try {
      patch({ profiles: await fetchDingTalkProfiles(signal) });
    } catch (error) {
      patch({ profiles: { profiles: [], currentId: null, error: errorMessage(error) } });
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
  await runDingTalkAction(() => startDingTalkLogin());
}

export async function signOutOfDingTalk(): Promise<void> {
  await runDingTalkAction(() => startDingTalkLogout());
}

export async function switchDingTalkProfile(id: string): Promise<void> {
  await runDingTalkAction(() => startDingTalkProfileSwitch(id));
}

export function useDingTalkPanel() {
  return dingtalkPanel.useSnapshot();
}

async function runDingTalkAction(action: () => Promise<void>): Promise<void> {
  const generation = actionGeneration + 1;
  actionGeneration = generation;
  dingtalkPanel.patch({ acting: true, actionError: null, actionDetail: null });
  try {
    await action();
  } catch (error) {
    if (!current(generation)) return;
    const failure = dingTalkActionFailure(error);
    dingtalkPanel.patch({
      acting: false,
      actionError: failure.code,
      actionDetail: failure.detail,
    });
    return;
  }
  if (!current(generation)) return;
  dingtalkPanel.patch({ acting: false, actionError: null, actionDetail: null });
  dingtalkPanel.reload();
}

function current(generation: number): boolean {
  return generation === actionGeneration && !dingtalkPanel.isReleased();
}
