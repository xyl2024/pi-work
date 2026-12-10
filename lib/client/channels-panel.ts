"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
} from "./panel-view-store";
import { createLoginPoll } from "./login-poll";
import {
  createChannel,
  deleteChannel,
  fetchChannels,
  fetchWechatLoginStatus,
  patchChannel,
  startWechatLogin,
  submitWechatLoginCode,
  switchChannelWorkspace,
  updateChannelExecution,
  type ChannelExecutionPatch,
} from "./channels-io";
import { isChannelFormDraftDirty, isChannelRenameDirty, isChannelsLeaveDirty, countChannelsDraftChanges } from "@/lib/shared/channels-close";
import { isLoginInProgress, type LoginPhase } from "@/lib/shared/channels-login";
import { registerMainViewLeaveGuard } from "./main-view-leave";
import { errorMessage } from "@/lib/shared/error-message";
import type { ChannelRecord, ChannelsPage } from "@/lib/shared/channels/types";

export interface ChannelsLoginState {
  channelId: string | null;
  sessionKey: string | null;
  qrDataUrl: string | null;
  qrUrl: string | null;
  expiresAt: number | null;
  phase: LoginPhase | null;
  phaseMessage: string | null;
  code: string;
  busy: boolean;
}

const IDLE_LOGIN: ChannelsLoginState = {
  channelId: null,
  sessionKey: null,
  qrDataUrl: null,
  qrUrl: null,
  expiresAt: null,
  phase: null,
  phaseMessage: null,
  code: "",
  busy: false,
};

export interface ChannelsViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  channels: ChannelRecord[];
  selectedChannelId: string | null;
  nameDraft: string;
  workspaceDraft: string | null;
  renameDraft: string | null;
  renameSaving: boolean;
  renameError: string | null;
  query: string;
  busy: boolean;
  login: ChannelsLoginState;
}

const INITIAL: ChannelsViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  channels: [],
  selectedChannelId: null,
  nameDraft: "",
  workspaceDraft: null,
  renameDraft: null,
  renameSaving: false,
  renameError: null,
  query: "",
  busy: false,
  login: IDLE_LOGIN,
};

const BROWSE_PAGE: ChannelsPage = { kind: "browse" };

const loginPoll = createLoginPoll<ChannelsViewState>({
  active: (state) =>
    isLoginInProgress(state.login.phase) &&
    state.login.channelId !== null &&
    state.login.sessionKey !== null,
  async tick(writer, isCurrent) {
    const { channelId, sessionKey } = writer.get().login;
    if (!channelId || !sessionKey) return;
    const result = await fetchWechatLoginStatus(channelId, sessionKey);
    if (!isCurrent()) return;
    if (result.kind === "expired") {
      writer.patch({
        login: {
          ...writer.get().login,
          phase: "expired",
          phaseMessage: "channels.sessionExpired",
        },
      });
      return;
    }
    writer.patch({
      login: { ...writer.get().login, phase: result.phase, phaseMessage: result.message ?? null },
    });
    if (result.phase === "confirmed") channelsPanel.reload();
  },
});

function stopChannelsRuntime(): void {
  loginPoll.stop();
}

export async function startLogin(channelId: string): Promise<{ ok: boolean; error?: string }> {
  const generation = loginPoll.invalidate();
  const scope = channelsPanel.scope();
  scope.patch({ login: { ...IDLE_LOGIN, channelId, phase: "waiting", busy: true } });
  try {
    const info = await startWechatLogin(channelId);
    if (generation !== loginPoll.epoch()) return { ok: false };
    scope.patch({
      login: {
        channelId,
        sessionKey: info.sessionKey,
        qrDataUrl: info.qrDataUrl,
        qrUrl: info.qrUrl,
        expiresAt: info.expiresAt,
        phase: "waiting",
        phaseMessage: null,
        code: "",
        busy: false,
      },
    });
    loginPoll.schedule();
    return { ok: true };
  } catch (e) {
    if (generation === loginPoll.epoch()) scope.patch({ login: IDLE_LOGIN });
    return { ok: false, error: errorMessage(e) };
  }
}

export function setLoginCode(code: string): void {
  const login = channelsPanel.get().login;
  if (login.channelId === null) return;
  channelsPanel.patch({ login: { ...login, code } });
}

export async function submitLoginCode(): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  const { channelId, sessionKey, code } = scope.get().login;
  if (!channelId || !sessionKey || !code.trim()) return { ok: false };
  scope.patch({ login: { ...scope.get().login, busy: true } });
  try {
    await submitWechatLoginCode(channelId, sessionKey, code.trim());
    scope.patch({ login: { ...scope.get().login, code: "", busy: false } });
    return { ok: true };
  } catch (e) {
    scope.patch({ login: { ...scope.get().login, busy: false } });
    return { ok: false, error: errorMessage(e) };
  }
}

export function refreshLoginQr(channelId: string): void {
  void startLogin(channelId);
}

export function stopLogin(): void {
  loginPoll.invalidate();
  channelsPanel.patch({ login: IDLE_LOGIN });
}

export function setChannelsNameDraft(nameDraft: string): void {
  channelsPanel.patch({ nameDraft });
}

export function setChannelWorkspaceDraft(workspaceDraft: string | null): void {
  channelsPanel.patch({ workspaceDraft });
}

export function reloadChannels(): void {
  channelsPanel.reload();
}

export function setChannelsQuery(query: string): void {
  channelsPanel.patch({ query });
}

export function openChannelDetail(channelId: string): void {
  channelsPanel.patch({ selectedChannelId: channelId, renameDraft: null, renameError: null });
}

export function clearChannelSelection(): void {
  channelsPanel.patch({ selectedChannelId: null, renameDraft: null, renameError: null });
}

export function setChannelRenameDraft(name: string): void {
  channelsPanel.patch({ renameDraft: name, renameError: null });
}

export function discardChannelDrafts(): void {
  stopLogin();
  channelsPanel.patch({
    nameDraft: "",
    workspaceDraft: null,
    renameDraft: null,
    renameError: null,
  });
}

export async function saveChannelRename(): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  const state = scope.get();
  const channel = state.channels.find((item) => item.id === state.selectedChannelId);
  if (!channel || state.renameSaving) return { ok: false };
  const name = (state.renameDraft ?? "").trim();
  if (!name || name === channel.name) return { ok: false };
  scope.patch({ renameSaving: true, renameError: null });
  try {
    const updated = await patchChannel(channel.id, { name });
    scope.patch({
      channels: replaceChannel(scope.get().channels, updated),
      renameDraft: null,
      renameSaving: false,
    });
    return { ok: true };
  } catch (e) {
    scope.patch({ renameSaving: false, renameError: errorMessage(e) });
    return { ok: false, error: errorMessage(e) };
  }
}

export function selectChannelsDraftState(state: ChannelsViewState): {
  dirty: boolean;
  changes: number;
  formDirty: boolean;
  renameDirty: boolean;
} {
  const channel = state.channels.find((item) => item.id === state.selectedChannelId);
  const draft = {
    nameDraft: state.nameDraft,
    workspaceDraft: state.workspaceDraft,
    renameDraft: state.renameDraft,
    channelName: channel?.name ?? null,
  };
  return {
    dirty: isChannelsLeaveDirty({ ...draft, loginPhase: state.login.phase }),
    changes: countChannelsDraftChanges(draft),
    formDirty: isChannelFormDraftDirty(draft),
    renameDirty: isChannelRenameDirty(draft.renameDraft, draft.channelName),
  };
}

export function openChannelForm(): void {
  channelsPanel.patch({ nameDraft: "", workspaceDraft: null, renameDraft: null, renameError: null });
  channelsPanel.openPage({ kind: "form" });
}

export function discardChannelForm(): void {
  channelsPanel.patch({ nameDraft: "", workspaceDraft: null });
  channelsPanel.back();
}

export async function createChannelInStore(): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  const { nameDraft, workspaceDraft } = scope.get();
  const name = nameDraft.trim();
  if (!name) return { ok: false, error: "name_required" };
  if (scope.get().busy) return { ok: false };
  scope.patch({ busy: true });
  try {
    const channel = await createChannel(name);
    if (workspaceDraft) await switchChannelWorkspace(channel.id, workspaceDraft);
    scope.patch({
      channels: [channel, ...scope.get().channels],
      selectedChannelId: channel.id,
      nameDraft: "",
      workspaceDraft: null,
      busy: false,
    });
    channelsPanel.resetPages();
    if (workspaceDraft) channelsPanel.reload();
    return { ok: true };
  } catch (e) {
    scope.patch({ busy: false });
    return { ok: false, error: errorMessage(e) };
  }
}

export async function renameChannel(
  channelId: string,
  name: string,
): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "invalid_name" };
  if (scope.get().busy) return { ok: false };
  scope.patch({ busy: true });
  try {
    const channel = await patchChannel(channelId, { name: trimmed });
    scope.patch({ channels: replaceChannel(scope.get().channels, channel), busy: false });
    return { ok: true };
  } catch (e) {
    scope.patch({ busy: false });
    return { ok: false, error: errorMessage(e) };
  }
}

export async function toggleChannelEnabled(
  channelId: string,
  enabled: boolean,
): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  if (scope.get().busy) return { ok: false };
  scope.patch({ busy: true });
  try {
    const channel = await patchChannel(channelId, { status: enabled ? "connected" : "disabled" });
    scope.patch({ channels: replaceChannel(scope.get().channels, channel), busy: false });
    return { ok: true };
  } catch (e) {
    scope.patch({ busy: false });
    return { ok: false, error: errorMessage(e) };
  }
}

export async function setChannelExecution(
  channelId: string,
  patch: ChannelExecutionPatch,
): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  try {
    const channel = await updateChannelExecution(channelId, patch);
    scope.patch({ channels: replaceChannel(scope.get().channels, channel) });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export async function removeChannel(channelId: string): Promise<{ ok: boolean; error?: string }> {
  const scope = channelsPanel.scope();
  if (scope.get().busy) return { ok: false };
  scope.patch({ busy: true });
  try {
    await deleteChannel(channelId);
    scope.patch({
      channels: scope.get().channels.filter((channel) => channel.id !== channelId),
      selectedChannelId: null,
      renameDraft: null,
      renameError: null,
      busy: false,
    });
    return { ok: true };
  } catch (e) {
    scope.patch({ busy: false });
    return { ok: false, error: errorMessage(e) };
  }
}

function replaceChannel(channels: ChannelRecord[], next: ChannelRecord): ChannelRecord[] {
  return channels.map((channel) => (channel.id === next.id ? next : channel));
}

const channelsAdapter: PanelViewAdapter<ChannelsViewState, ChannelsPage, void, string> = {
  kind: "channels",
  initial: INITIAL,
  rootPage: BROWSE_PAGE,
  loadPolicy: "once",
  key: () => "channels",
  async load(_key, { patch, signal }) {
    patch({ loading: true, loadError: null });
    try {
      const channels = await fetchChannels(signal);
      patch({ loading: false, loaded: true, channels });
    } catch (e) {
      patch({ loading: false, loaded: false, loadError: errorMessage(e) });
    }
  },
  start(writer) {
    loginPoll.start(writer);
  },
  stop: stopChannelsRuntime,
  release: stopChannelsRuntime,
  status(state) {
    return isLoginInProgress(state.login.phase);
  },
};

export const channelsPanel: PanelViewStore<ChannelsViewState, ChannelsPage, void> =
  createPanelViewStore(channelsAdapter);

registerMainViewLeaveGuard("channels", {
  dirty: () => selectChannelsDraftState(channelsPanel.get()).dirty,
  changes: () => selectChannelsDraftState(channelsPanel.get()).changes,
  discard: discardChannelDrafts,
});

export function useChannelsPanel() {
  return channelsPanel.useSnapshot();
}
