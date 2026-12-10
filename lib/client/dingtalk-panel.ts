"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import { fetchDingTalkStatus } from "./dingtalk-io";
import { errorMessage } from "@/lib/shared/error-message";
import type { DingTalkAuthStatus } from "@/lib/shared/dingtalk-auth";

export interface DingTalkViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  status: DingTalkAuthStatus | null;
}

type DingTalkPage = { kind: "root" };

const ROOT_PAGE: DingTalkPage = { kind: "root" };

const INITIAL: DingTalkViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  status: null,
};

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
  release() {},
};

export const dingtalkPanel: PanelViewStore<DingTalkViewState, DingTalkPage, void> =
  createPanelViewStore(dingtalkAdapter);

export function openDingTalk(): void {
  dingtalkPanel.open();
}

export function reloadDingTalkStatus(): void {
  dingtalkPanel.reload();
}

export function useDingTalkPanel() {
  return dingtalkPanel.useSnapshot();
}
