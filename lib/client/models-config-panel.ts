"use client";

import {
  createPanelViewStore,
  type PanelViewAdapter,
  type PanelViewStore,
  type PanelViewWriter,
} from "./panel-view-store";
import { isContentEqual } from "./shallowEqual";
import {
  fetchAgentDefaultModel,
  fetchApiKeyProviders,
  fetchModelsConfigPayload,
  fetchOAuthProviders,
  putAgentDefaultModel,
  putModelsConfig,
  type AgentDefaultModel,
} from "./models-config-io";
import {
  isModelsConfigDirty,
  missingModelIdProblem,
  modelsConfigChangedProviders,
  modelsConfigDraftFrom,
  modelsConfigProblem,
  modelsConfigProblemAt,
  parseModelEntryJson,
  parseProviderEntryJson,
  withAddedModel,
  withCustomProvider,
  withModel,
  withModelFromCatalog,
  withProvider,
  withRenamedProvider,
  withoutModel,
  withoutProvider,
  type ModelsConfigProblem,
  type ModelsConfigProblemLocation,
  type ModelsConfigProviderRawEdit,
  type ModelsConfigRawEdit,
} from "@/lib/shared/models-config-draft";
import { registerMainViewLeaveGuard } from "./main-view-leave";
import type { MainViewSaveState } from "@/lib/shared/main-view-save-phase";
import { errorMessage } from "@/lib/shared/error-message";
import { withDiscoveredSelection, type DiscoveredModel } from "@/lib/shared/models-discover";
import { modelsConfigProviderSections, type ModelsConfigProviderKind } from "@/lib/shared/models-config-filter";
import type {
  ApiKeyProvider,
  ModelEntry,
  ModelsConfigPage,
  ModelsJson,
  OAuthLoginState,
  OAuthProvider,
  ProviderEntry,
  RuntimeModelInfo,
} from "@/lib/shared/models-config";
import {
  cancelActiveOAuthLogins,
  getOAuthLoginState,
  hasActiveOAuthLogin,
  subscribeOAuthLogins,
} from "./oauth-login-store";
import { OAUTH_LOGIN_IDLE } from "./oauth-login";

export const MODELS_CONFIG_ROOT_PAGE: ModelsConfigPage = { kind: "root" };

export type ModelsConfigPendingDelete =
  { kind: "provider"; name: string } | { kind: "model"; providerName: string; index: number };

export interface ModelsConfigDeleteConfirm {
  titleKey: string;
  descriptionKey: string;
  params: Record<string, string | number>;
  affectedModelCount: number;
}

export interface ModelsConfigProviderSelection {
  name: string;
  kind: ModelsConfigProviderKind;
}

export interface ModelsConfigViewState {
  loading: boolean;
  loaded: boolean;
  loadError: string | null;
  config: ModelsJson;
  providerNames: Record<string, string>;
  baseline: ModelsJson;
  rawEdit: ModelsConfigRawEdit | null;
  providerRawEdit: ModelsConfigProviderRawEdit | null;
  saving: boolean;
  saveError: string | null;
  oauthProviders: OAuthProvider[];
  apiKeyProviders: ApiKeyProvider[];
  oauthProviderId: string | null;
  oauthLogin: OAuthLoginState;
  oauthInProgress: boolean;
  selected: ModelsConfigProviderSelection | null;
  providerFilter: string;
  pendingDelete: ModelsConfigPendingDelete | null;
  defaultModel: AgentDefaultModel | null;
}

const EMPTY_CONFIG: ModelsJson = { providers: {} };

const INITIAL: ModelsConfigViewState = {
  loading: false,
  loaded: false,
  loadError: null,
  config: EMPTY_CONFIG,
  providerNames: {},
  baseline: EMPTY_CONFIG,
  rawEdit: null,
  providerRawEdit: null,
  saving: false,
  saveError: null,
  oauthProviders: [],
  apiKeyProviders: [],
  oauthProviderId: null,
  oauthLogin: OAUTH_LOGIN_IDLE,
  oauthInProgress: false,
  selected: null,
  providerFilter: "",
  pendingDelete: null,
  defaultModel: null,
};

export function selectModelsConfigDirty(state: ModelsConfigViewState): boolean {
  return (
    Object.entries(state.providerNames).some(([name, text]) => text.trim() !== name) ||
    isModelsConfigDirty({ config: state.config, baseline: state.baseline })
  );
}

function renamedProviders(state: ModelsConfigViewState): string[] {
  return Object.entries(state.providerNames)
    .filter(([name, text]) => text.trim() !== name)
    .map(([name]) => name);
}

export function selectModelsConfigChangedProviderNames(state: ModelsConfigViewState): string[] {
  return [
    ...new Set([
      ...modelsConfigChangedProviders({ config: state.config, baseline: state.baseline }),
      ...renamedProviders(state),
    ]),
  ];
}

export function selectModelsConfigChangeCount(state: ModelsConfigViewState): number {
  return selectModelsConfigChangedProviderNames(state).length;
}

function firstModelsConfigProviderSelection(input: {
  oauthProviders: readonly OAuthProvider[];
  apiKeyProviders: readonly ApiKeyProvider[];
  providers: NonNullable<ModelsJson["providers"]>;
  providerNames: Record<string, string>;
}): ModelsConfigProviderSelection | null {
  for (const section of modelsConfigProviderSections(input)) {
    const row = section.rows[0];
    if (row) return { name: row.id, kind: row.kind };
  }
  return null;
}

const AUTOSAVE_DELAY_MS = 800;

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

export function cancelModelsConfigAutosave(): void {
  if (autosaveTimer === null) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
}

function scheduleModelsConfigAutosave(): void {
  cancelModelsConfigAutosave();
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    const state = modelsConfigPanel.get();
    if (state.saving) {
      scheduleModelsConfigAutosave();
      return;
    }
    if (
      state.saveError !== null ||
      state.rawEdit !== null ||
      state.providerRawEdit !== null ||
      selectModelsConfigProblem(state) !== null ||
      !selectModelsConfigDirty(state)
    ) {
      return;
    }
    void saveModelsConfig();
  }, AUTOSAVE_DELAY_MS);
}

function draftEdit(patch: Partial<ModelsConfigViewState>): Partial<ModelsConfigViewState> {
  scheduleModelsConfigAutosave();
  return { ...patch, saveError: null };
}

const PROVIDER_DELETE_DESCRIPTION = 'Delete "{name}" and its {n} model definitions?';
const MODEL_DELETE_DESCRIPTION = 'Delete model "{name}"?';

export function selectModelsConfigDeleteConfirm(state: ModelsConfigViewState): ModelsConfigDeleteConfirm | null {
  const pending = state.pendingDelete;
  if (!pending) return null;
  if (pending.kind === "provider") {
    const provider = state.config.providers?.[pending.name];
    if (!provider) return null;
    return {
      titleKey: "Delete provider",
      descriptionKey: PROVIDER_DELETE_DESCRIPTION,
      params: { name: state.providerNames[pending.name] ?? pending.name, n: provider.models?.length ?? 0 },
      affectedModelCount: provider.models?.length ?? 0,
    };
  }
  const model = state.config.providers?.[pending.providerName]?.models?.[pending.index];
  if (!model) return null;
  return {
    titleKey: "Delete model",
    descriptionKey: MODEL_DELETE_DESCRIPTION,
    params: { name: model.name?.trim() || model.id?.trim() || "Untitled model" },
    affectedModelCount: 1,
  };
}

export function selectModelsConfigSaveState(state: ModelsConfigViewState): MainViewSaveState {
  return {
    dirty: selectModelsConfigDirty(state),
    saving: state.saving,
    saveError: state.saveError,
    blocked: selectModelsConfigProblem(state) !== null,
  };
}

export function selectModelsConfigProblem(state: ModelsConfigViewState): ModelsConfigProblem | null {
  for (const [name, text] of Object.entries(state.providerNames)) {
    if (!text.trim()) {
      return modelsConfigProblemAt("provider-name", "Provider name cannot be empty", {
        providerName: name,
        index: null,
      });
    }
  }
  const claimed = new Map<string, string>();
  for (const name of Object.keys(state.config.providers ?? {})) {
    const nextName = (state.providerNames[name] ?? name).trim();
    const owner = claimed.get(nextName);
    if (owner !== undefined) {
      return modelsConfigProblemAt("provider-name-conflict", "Name already exists", {
        providerName: name,
        index: null,
      });
    }
    claimed.set(nextName, name);
  }
  const rawEdit = state.rawEdit;
  if (rawEdit) {
    const rawProblem = modelsConfigProblem(rawEdit.text, rawEdit.providerName);
    if (rawProblem) return { ...rawProblem, location: { providerName: rawEdit.providerName, index: rawEdit.index } };
  }
  const providerRawEdit = state.providerRawEdit;
  if (providerRawEdit) {
    const rawProblem = modelsConfigProblem(providerRawEdit.text, providerRawEdit.providerName);
    if (rawProblem) return rawProblem;
  }
  return missingModelIdProblem(state.config);
}

export function focusModelsConfigProblem(problem: ModelsConfigProblem): void {
  const location: ModelsConfigProblemLocation = problem.location;
  const providerName = location.providerName;
  if (!providerName) {
    modelsConfigPanel.resetPages();
    return;
  }
  const provider = modelsConfigPanel.get().config.providers?.[providerName];
  const index = location.index;
  if (!provider || index === null) {
    openModelsConfigProviderForm(providerName);
    return;
  }
  openModelsConfigModel(providerName, index);
}

export function revertModelsConfigDraft(): void {
  cancelModelsConfigAutosave();
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch({
    config: state.baseline,
    providerNames: {},
    rawEdit: null,
    providerRawEdit: null,
    saveError: null,
    pendingDelete: null,
  });
}

function sameStack(pages: readonly ModelsConfigPage[], stack: readonly ModelsConfigPage[]): boolean {
  if (pages.length !== stack.length) return false;
  return pages.every((page, index) => isContentEqual(page, stack[index]));
}

function replacePages(pages: readonly ModelsConfigPage[]): void {
  if (sameStack(modelsConfigPanel.pages(), pages)) return;
  modelsConfigPanel.resetPages();
  for (const page of pages.slice(1)) modelsConfigPanel.openPage(page);
}

function pageProviderName(page: ModelsConfigPage): string | null {
  switch (page.kind) {
    case "provider":
      return page.name;
    case "model":
    case "fillModel":
    case "discover":
      return page.providerName;
    default:
      return null;
  }
}

function openPanelPage(page: ModelsConfigPage): void {
  const current = modelsConfigPanel.get().selected;
  const providerName = pageProviderName(page);
  const selected = providerName === null ? current : { name: providerName, kind: current?.kind ?? "custom" };
  modelsConfigPanel.patch({ selected, rawEdit: null, providerRawEdit: null });
  if (page.kind === "root") {
    modelsConfigPanel.resetPages();
    return;
  }
  replacePages([MODELS_CONFIG_ROOT_PAGE, page]);
}

function renameProviderPage(pages: readonly ModelsConfigPage[], oldName: string, newName: string): ModelsConfigPage[] {
  return pages.map((page) => {
    if (page.kind === "provider" && page.name === oldName) return { kind: "provider", name: newName };
    if (page.kind === "model" && page.providerName === oldName) return { ...page, providerName: newName };
    if (page.kind === "fillModel" && page.providerName === oldName) return { ...page, providerName: newName };
    if (page.kind === "discover" && page.providerName === oldName) return { ...page, providerName: newName };
    return page;
  });
}

let unsubscribeOAuth: (() => void) | null = null;

function patchOAuthPhase(writer: PanelViewWriter<ModelsConfigViewState, ModelsConfigPage>): void {
  const providerId = writer.get().oauthProviderId;
  writer.patch({
    oauthInProgress: hasActiveOAuthLogin(),
    oauthLogin: providerId ? getOAuthLoginState(providerId) : OAUTH_LOGIN_IDLE,
  });
}

const modelsConfigAdapter: PanelViewAdapter<ModelsConfigViewState, ModelsConfigPage, void, string> = {
  kind: "modelsConfig",
  initial: INITIAL,
  rootPage: MODELS_CONFIG_ROOT_PAGE,
  loadPolicy: "once",
  key: () => "models-config",
  start(writer) {
    unsubscribeOAuth?.();
    unsubscribeOAuth = subscribeOAuthLogins(() => patchOAuthPhase(writer));
    patchOAuthPhase(writer);
  },
  stop() {
    unsubscribeOAuth?.();
    unsubscribeOAuth = null;
  },
  async load(_key, { get, patch, signal }) {
    cancelModelsConfigAutosave();
    const current = get();
    patch({ loading: true, loadError: null });
    try {
      const [raw, defaultModel, oauthProviders, apiKeyProviders] = await Promise.all([
        fetchModelsConfigPayload(),
        fetchAgentDefaultModel().catch(() => null),
        fetchOAuthProviders().catch(() => current.oauthProviders),
        fetchApiKeyProviders().catch(() => current.apiKeyProviders),
      ]);
      if (signal.aborted) return;
      const draft = modelsConfigDraftFrom(raw);
      const selected =
        current.selected ??
        firstModelsConfigProviderSelection({
          oauthProviders,
          apiKeyProviders,
          providers: draft.config.providers ?? {},
          providerNames: current.providerNames,
        });
      patch({
        loading: false,
        loaded: true,
        config: draft.config,
        baseline: draft.baseline,
        defaultModel,
        oauthProviders,
        apiKeyProviders,
        selected,
      });
    } catch (e) {
      if (signal.aborted) return;
      patch({ loading: false, loadError: errorMessage(e) });
    }
  },
  release() {
    cancelModelsConfigAutosave();
    cancelActiveOAuthLogins();
  },
  afterBack({ writer }) {
    writer.patch({ rawEdit: null, providerRawEdit: null });
  },
  isSiblingPage(next, current) {
    return next.kind !== "root" && next.kind === current.kind;
  },
};

export const modelsConfigPanel: PanelViewStore<ModelsConfigViewState, ModelsConfigPage, void> =
  createPanelViewStore(modelsConfigAdapter);

export function discardModelsConfigDraft(): void {
  cancelModelsConfigAutosave();
  const state = modelsConfigPanel.get();
  cancelActiveOAuthLogins();
  modelsConfigPanel.patch({
    config: state.baseline,
    providerNames: {},
    rawEdit: null,
    providerRawEdit: null,
    saving: false,
    saveError: null,
    pendingDelete: null,
  });
  modelsConfigPanel.resetPages();
}

registerMainViewLeaveGuard("modelsConfig", {
  dirty: () => {
    const state = modelsConfigPanel.get();
    return selectModelsConfigDirty(state) || state.oauthInProgress;
  },
  changes: () => selectModelsConfigChangeCount(modelsConfigPanel.get()),
  discard: discardModelsConfigDraft,
});

export function useModelsConfigPanel() {
  return modelsConfigPanel.useSnapshot();
}

export function reloadModelsConfigOAuthProviders(): void {
  const scope = modelsConfigPanel.scope();
  void fetchOAuthProviders()
    .then((oauthProviders) => scope.patch({ oauthProviders }))
    .catch(() => {});
}

export function reloadModelsConfigApiKeyProviders(): void {
  const scope = modelsConfigPanel.scope();
  void fetchApiKeyProviders()
    .then((apiKeyProviders) => scope.patch({ apiKeyProviders }))
    .catch(() => {});
}

export async function saveModelsConfig(): Promise<{ ok: boolean; error?: string }> {
  cancelModelsConfigAutosave();
  const scope = modelsConfigPanel.scope();
  const state = scope.get();
  const problem = selectModelsConfigProblem(state);
  if (problem) return { ok: false, error: problem.message };
  const pendingNames = { ...state.providerNames };
  const renames = Object.entries(pendingNames)
    .map(([name, text]) => [name, text.trim()] as const)
    .filter(([name, nextName]) => name !== nextName);
  let payload = state.config;
  for (const [name, nextName] of renames) {
    payload = withRenamedProvider(payload, name, nextName);
  }
  scope.patch({ saving: true, saveError: null });
  try {
    const result = await putModelsConfig(payload);
    if (!result.ok) {
      const error = result.error ?? "unknown";
      scope.patch({ saving: false, saveError: error });
      return { ok: false, error };
    }
    const latest = scope.get();
    let config = latest.config;
    let pages = modelsConfigPanel.pages();
    let rawEdit = latest.rawEdit;
    let providerRawEdit = latest.providerRawEdit;
    let selected = latest.selected;
    const providerNames = { ...latest.providerNames };
    for (const [name, nextName] of renames) {
      config = withRenamedProvider(config, name, nextName);
      pages = renameProviderPage(pages, name, nextName);
      if (selected?.name === name) selected = { ...selected, name: nextName };
      if (rawEdit?.providerName === name) rawEdit = { ...rawEdit, providerName: nextName };
      if (providerRawEdit?.providerName === name) providerRawEdit = { ...providerRawEdit, providerName: nextName };
      const currentText = providerNames[name];
      delete providerNames[name];
      if (currentText !== undefined && currentText !== pendingNames[name]) {
        providerNames[nextName] = currentText;
      }
    }
    for (const [name, text] of Object.entries(pendingNames)) {
      if (text.trim() === name && providerNames[name] === text) delete providerNames[name];
    }
    const renamedDefault = renames.find(([name]) => latest.defaultModel?.provider === name);
    if (renamedDefault && latest.defaultModel) {
      const nextDefault = {
        provider: pendingNames[renamedDefault[0]]!.trim(),
        modelId: latest.defaultModel.modelId,
      };
      void putAgentDefaultModel(nextDefault).then((r) => {
        if (r.ok) modelsConfigPanel.patch({ defaultModel: nextDefault });
      });
    }
    scope.patch({
      config,
      rawEdit,
      providerRawEdit,
      providerNames,
      selected,
      saving: false,
      saveError: null,
      baseline: payload,
    });
    replacePages(pages);
    return { ok: true };
  } catch (e) {
    const error = String(e);
    scope.patch({ saving: false, saveError: error });
    return { ok: false, error };
  }
}

export function selectModelsConfigProvider(name: string, kind: ModelsConfigProviderKind = "custom"): void {
  modelsConfigPanel.patch({ selected: { name, kind }, rawEdit: null, providerRawEdit: null });
  if (modelsConfigPanel.currentPage().kind !== "root") modelsConfigPanel.resetPages();
}

export function openModelsConfigProviderForm(name: string): void {
  openPanelPage({ kind: "provider", name });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function clearModelsConfigProvider(): void {
  modelsConfigPanel.patch({ selected: null, rawEdit: null, providerRawEdit: null });
}

export function setModelsConfigProviderFilter(query: string): void {
  modelsConfigPanel.patch({ providerFilter: query });
}

export function openModelsConfigModel(providerName: string, index: number): void {
  openPanelPage({ kind: "model", providerName, index });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function openModelsConfigOAuth(providerId: string): void {
  modelsConfigPanel.patch({
    selected: { name: providerId, kind: "subscription" },
    oauthProviderId: providerId,
    oauthLogin: getOAuthLoginState(providerId),
    oauthInProgress: hasActiveOAuthLogin(),
  });
  openPanelPage({ kind: "oauth", providerId });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function openModelsConfigApiKey(providerId: string): void {
  modelsConfigPanel.patch({ selected: { name: providerId, kind: "apiKey" } });
  openPanelPage({ kind: "apikey", providerId });
  modelsConfigPanel.patch({ rawEdit: null });
}

export async function requestModelsConfigSetDefault(providerName: string, modelId: string): Promise<void> {
  const scope = modelsConfigPanel.scope();
  const result = await putAgentDefaultModel({ provider: providerName, modelId });
  if (result.ok) {
    scope.patch({ defaultModel: { provider: providerName, modelId }, saveError: null });
  } else {
    scope.patch({ saveError: result.error ?? "unknown" });
  }
}

export function openModelsConfigConvert(providerId: string): void {
  openPanelPage({ kind: "convert", providerId });
}

export async function convertModelsConfigProvider(
  providerId: string,
  modelIds: string[],
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  try {
    const res = await fetch("/api/models-config/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ providerId, modelIds }),
    });
    const body = (await res.json()) as { name?: string; error?: string };
    if (!res.ok || !body.name) return { ok: false, error: body.error ?? `HTTP ${res.status}` };
    const raw = await fetchModelsConfigPayload();
    const draft = modelsConfigDraftFrom(raw);
    modelsConfigPanel.patch({
      config: draft.config,
      baseline: draft.baseline,
      selected: { name: body.name, kind: "custom" },
    });
    openPanelPage({ kind: "provider", name: body.name });
    return { ok: true, name: body.name };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export function openModelsConfigAddProvider(): void {
  openPanelPage({ kind: "addProvider" });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function openModelsConfigFillModel(providerName: string, index: number): void {
  openPanelPage({ kind: "fillModel", providerName, index });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function openModelsConfigDiscover(providerName: string): void {
  const top = modelsConfigPanel.currentPage();
  const pages: ModelsConfigPage[] = [MODELS_CONFIG_ROOT_PAGE];
  if (top.kind === "provider") pages.push(top);
  pages.push({ kind: "discover", providerName });
  const current = modelsConfigPanel.get().selected;
  modelsConfigPanel.patch({
    selected: { name: providerName, kind: current?.kind ?? "custom" },
    rawEdit: null,
    providerRawEdit: null,
  });
  replacePages(pages);
}

export function applyModelsConfigDiscoveredModels(
  providerName: string,
  discovered: readonly DiscoveredModel[],
  checkedModelIds: readonly string[],
): void {
  const state = modelsConfigPanel.get();
  const provider = state.config.providers?.[providerName];
  if (!provider) return;
  const lockedIds = state.defaultModel?.provider === providerName ? [state.defaultModel.modelId] : [];
  const models = withDiscoveredSelection(provider.models ?? [], discovered, checkedModelIds, lockedIds);
  modelsConfigPanel.patch(
    draftEdit({
      config: withProvider(state.config, providerName, { ...provider, models: models.length ? models : undefined }),
    }),
  );
  modelsConfigPanel.back();
}

export function addModelsConfigCustomProvider(): void {
  const { config, name } = withCustomProvider(modelsConfigPanel.get().config);
  modelsConfigPanel.patch(draftEdit({ config }));
  openPanelPage({ kind: "provider", name });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function updateModelsConfigProvider(name: string, provider: ProviderEntry): void {
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch(draftEdit({ config: withProvider(state.config, name, provider) }));
}

export function renameModelsConfigProvider(oldName: string, newName: string): void {
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch(draftEdit({ providerNames: { ...state.providerNames, [oldName]: newName } }));
}

export function requestModelsConfigProviderDelete(name: string): void {
  if (!modelsConfigPanel.get().config.providers?.[name]) return;
  modelsConfigPanel.patch({ pendingDelete: { kind: "provider", name } });
}

export function requestModelsConfigModelDelete(providerName: string, index: number): void {
  if (!modelsConfigPanel.get().config.providers?.[providerName]?.models?.[index]) return;
  modelsConfigPanel.patch({ pendingDelete: { kind: "model", providerName, index } });
}

export function cancelModelsConfigDelete(): void {
  modelsConfigPanel.patch({ pendingDelete: null });
}

export function confirmModelsConfigDelete(): void {
  const pending = modelsConfigPanel.get().pendingDelete;
  if (!pending) return;
  modelsConfigPanel.patch({ pendingDelete: null });
  if (pending.kind === "provider") deleteModelsConfigProvider(pending.name);
  else removeModelsConfigModel(pending.providerName, pending.index);
}

function deleteModelsConfigProvider(name: string): void {
  const state = modelsConfigPanel.get();
  const providerNames = { ...state.providerNames };
  delete providerNames[name];
  modelsConfigPanel.patch(
    draftEdit({
      providerNames,
      config: withoutProvider(state.config, name),
      rawEdit: null,
      providerRawEdit: null,
      selected: state.selected?.name === name ? null : state.selected,
    }),
  );
  modelsConfigPanel.resetPages();
  void saveModelsConfig();
}

export function updateModelsConfigModel(providerName: string, index: number, model: ModelEntry): void {
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch(draftEdit({ config: withModel(state.config, providerName, index, model) }));
}

export function addModelsConfigModel(providerName: string): void {
  const { config, index } = withAddedModel(modelsConfigPanel.get().config, providerName);
  modelsConfigPanel.patch(draftEdit({ config }));
  openPanelPage({ kind: "model", providerName, index });
  modelsConfigPanel.patch({ rawEdit: null });
}

export function fillModelsConfigModelFromCatalog(providerName: string, index: number, source: RuntimeModelInfo): void {
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch(
    draftEdit({
      config: withModelFromCatalog(state.config, providerName, index, source),
    }),
  );
  openPanelPage({ kind: "model", providerName, index });
}

function removeModelsConfigModel(providerName: string, index: number): void {
  const state = modelsConfigPanel.get();
  modelsConfigPanel.patch(draftEdit({ config: withoutModel(state.config, providerName, index), rawEdit: null }));
  modelsConfigPanel.resetPages();
  void saveModelsConfig();
}

export function beginModelsConfigRawEdit(providerName: string, index: number, text: string): void {
  modelsConfigPanel.patch(draftEdit({ rawEdit: { providerName, index, originalJson: text, text } }));
}

export function updateModelsConfigRawEdit(text: string): void {
  const state = modelsConfigPanel.get();
  const rawEdit = state.rawEdit;
  if (!rawEdit) return;
  const parsed = parseModelEntryJson(text);
  modelsConfigPanel.patch(
    draftEdit({
      rawEdit: { ...rawEdit, text },
      config: parsed.ok ? withModel(state.config, rawEdit.providerName, rawEdit.index, parsed.model) : state.config,
    }),
  );
}

export function applyModelsConfigRawEdit(): void {
  const rawEdit = modelsConfigPanel.get().rawEdit;
  if (!rawEdit) return;
  if (!parseModelEntryJson(rawEdit.text).ok) return;
  modelsConfigPanel.patch(draftEdit({ rawEdit: null }));
}

export function cancelModelsConfigRawEdit(): void {
  const state = modelsConfigPanel.get();
  const rawEdit = state.rawEdit;
  if (!rawEdit) return;
  const parsed = parseModelEntryJson(rawEdit.originalJson);
  modelsConfigPanel.patch(
    draftEdit({
      rawEdit: null,
      config: parsed.ok ? withModel(state.config, rawEdit.providerName, rawEdit.index, parsed.model) : state.config,
    }),
  );
}

export function beginModelsConfigProviderRawEdit(providerName: string, text: string): void {
  modelsConfigPanel.patch(draftEdit({ providerRawEdit: { providerName, originalJson: text, text } }));
}

export function updateModelsConfigProviderRawEdit(text: string): void {
  const state = modelsConfigPanel.get();
  const providerRawEdit = state.providerRawEdit;
  if (!providerRawEdit) return;
  const parsed = parseProviderEntryJson(text);
  modelsConfigPanel.patch(
    draftEdit({
      providerRawEdit: { ...providerRawEdit, text },
      config: parsed.ok ? withProvider(state.config, providerRawEdit.providerName, parsed.provider) : state.config,
    }),
  );
}

export function applyModelsConfigProviderRawEdit(): void {
  const providerRawEdit = modelsConfigPanel.get().providerRawEdit;
  if (!providerRawEdit) return;
  if (!parseProviderEntryJson(providerRawEdit.text).ok) return;
  modelsConfigPanel.patch(draftEdit({ providerRawEdit: null }));
}

export function cancelModelsConfigProviderRawEdit(): void {
  const state = modelsConfigPanel.get();
  const providerRawEdit = state.providerRawEdit;
  if (!providerRawEdit) return;
  const parsed = parseProviderEntryJson(providerRawEdit.originalJson);
  modelsConfigPanel.patch(
    draftEdit({
      providerRawEdit: null,
      config: parsed.ok ? withProvider(state.config, providerRawEdit.providerName, parsed.provider) : state.config,
    }),
  );
}
