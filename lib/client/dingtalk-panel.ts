"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
  type PanelViewWriter,
} from "./panel-view-store";
import {
  dingTalkActionFailure,
  fetchDingTalkLoginFrame,
  fetchDingTalkProfiles,
  fetchDingTalkStatus,
  startDingTalkLogin,
  startDingTalkLogout,
  startDingTalkProfileSwitch,
} from "./dingtalk-io";
import { errorMessage } from "@/lib/shared/error-message";
import type {
  DingTalkAuthSnapshot,
  DingTalkProfileOverview,
} from "@/lib/shared/dingtalk-auth";
import type { DingTalkLoginFrame, DingTalkLoginPhase } from "@/lib/shared/dingtalk-login";

export interface DingTalkLoginState {
  sessionId: number | null;
  cursor: number;
  output: string;
  pending: boolean;
  phase: DingTalkLoginPhase | null;
  exitCode: number | null;
  detail: string | null;
}

export const IDLE_LOGIN: DingTalkLoginState = {
  sessionId: null,
  cursor: 0,
  output: "",
  pending: false,
  phase: null,
  exitCode: null,
  detail: null,
};

export interface DingTalkViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  status: DingTalkAuthSnapshot | null;
  profiles: DingTalkProfileOverview | null;
  acting: boolean;
  actionError: string | null;
  actionDetail: string | null;
  login: DingTalkLoginState;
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
  login: IDLE_LOGIN,
};

export const LOGIN_POLL_MS = 2000;

let actionGeneration = 0;
let loginGeneration = 0;
let loginPollWriter: PanelViewWriter<DingTalkViewState, DingTalkPage> | null = null;
let loginPollTimer: ReturnType<typeof setTimeout> | null = null;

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
  start(writer) {
    loginPollWriter = writer;
    scheduleLoginPoll();
  },
  stop: stopDingTalkRuntime,
  release: stopDingTalkRuntime,
  status(state) {
    return state.login.pending;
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
  const generation = beginAction();
  stopLoginPoll();
  loginGeneration += 1;
  dingtalkPanel.patch({ login: IDLE_LOGIN });
  let frame: DingTalkLoginFrame;
  try {
    frame = await startDingTalkLogin();
  } catch (error) {
    failAction(generation, error);
    return;
  }
  if (!current(generation)) return;
  dingtalkPanel.patch({ acting: false, login: mergeFrame(IDLE_LOGIN, frame) });
  scheduleLoginPoll();
}

export async function signOutOfDingTalk(): Promise<void> {
  await runDingTalkAction(startDingTalkLogout);
}

export async function switchDingTalkProfile(id: string): Promise<void> {
  await runDingTalkAction(() => startDingTalkProfileSwitch(id));
}

export function cancelDingTalkLogin(): void {
  stopLoginPoll();
  loginGeneration += 1;
  dingtalkPanel.patch({ login: IDLE_LOGIN });
}

export function useDingTalkPanel() {
  return dingtalkPanel.useSnapshot();
}

async function runDingTalkAction(action: () => Promise<void>): Promise<void> {
  const generation = beginAction();
  try {
    await action();
  } catch (error) {
    failAction(generation, error);
    return;
  }
  if (!current(generation)) return;
  dingtalkPanel.patch({ acting: false });
  dingtalkPanel.reload();
}

function beginAction(): number {
  const generation = actionGeneration + 1;
  actionGeneration = generation;
  dingtalkPanel.patch({ acting: true, actionError: null, actionDetail: null });
  return generation;
}

function failAction(generation: number, error: unknown): void {
  if (!current(generation)) return;
  const failure = dingTalkActionFailure(error);
  dingtalkPanel.patch({
    acting: false,
    actionError: failure.code,
    actionDetail: failure.detail,
  });
}

function stopLoginPoll(): void {
  if (loginPollTimer === null) return;
  clearTimeout(loginPollTimer);
  loginPollTimer = null;
}

function stopDingTalkRuntime(): void {
  stopLoginPoll();
  loginGeneration += 1;
  loginPollWriter = null;
}

function scheduleLoginPoll(): void {
  if (loginPollTimer !== null) return;
  const writer = loginPollWriter;
  if (writer === null) return;
  if (!writer.get().login.pending) return;
  loginPollTimer = setTimeout(() => {
    loginPollTimer = null;
    void pollLogin();
  }, LOGIN_POLL_MS);
}

async function pollLogin(): Promise<void> {
  const writer = loginPollWriter;
  if (writer === null) return;
  const { sessionId, cursor } = writer.get().login;
  if (sessionId === null) return;
  const generation = loginGeneration;
  try {
    const frame = await fetchDingTalkLoginFrame(sessionId, cursor);
    if (generation !== loginGeneration || loginPollWriter !== writer) return;
    if (frame === null) {
      writer.patch({
        login: { ...writer.get().login, pending: false, phase: "failed", detail: null },
      });
      return;
    }
    writer.patch({ login: mergeFrame(writer.get().login, frame) });
    if (!frame.pending) {
      if (frame.phase === "signed-in") dingtalkPanel.reload();
      return;
    }
  } catch {}
  if (generation !== loginGeneration) return;
  scheduleLoginPoll();
}

function mergeFrame(login: DingTalkLoginState, frame: DingTalkLoginFrame): DingTalkLoginState {
  return {
    sessionId: frame.sessionId,
    cursor: frame.cursor,
    output: login.output + frame.chunk,
    pending: frame.pending,
    phase: frame.phase,
    exitCode: frame.exitCode,
    detail: frame.detail,
  };
}

function current(generation: number): boolean {
  return generation === actionGeneration && !dingtalkPanel.isReleased();
}
