import { readFileSync, statSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { load, dump } from "js-yaml";
import { createLogger } from "./logger";
import { dataPath } from "./data-dir";
import {
  UI_SOUND_EVENT_IDS,
  type AgentLanguageConfig,
  type AppendSystemConfig,
  type PiWorkConfig,
  type TextSelectionToolbarConfig,
  type AssistantConfig,
  type ExperimentalConfig,
  type MemoryConfig,
  type VisualRepliesConfig,
  type SuggestedPromptConfig,
  type UiSoundEventId,
  type UiSoundsConfig,
  WALLPAPER_INTENSITY,
  isWallpaperId,
  type WallpaperConfig,
} from "../shared/config-types";
import { DEFAULT_UI_SOUND_EVENTS } from "../shared/ui-sounds-defaults";
import {
  DEFAULT_MEMORY_DREAM_CRON,
  DEFAULT_MEMORY_DREAM_RHYTHM,
  isMemoryDreamRhythm,
} from "../shared/memory-dream-schedule";
import { DEFAULT_SANDBOX_POLICY, parseSandboxPolicy } from "../shared/sandbox-policy";
import type { NetworkProxyConfig } from "../shared/config-types";
import {
  FILE_VIEWER_LIMITS,
  FILE_VIEWER_KINDS,
  FILE_VIEWER_DEFAULT_MAX_SIZE_MB,
  type FileViewerConfig,
  type FileViewerMaxSizeMb,
} from "../shared/file-viewer-limits";

const log = createLogger("config");

declare global {
  var __piWorkConfigCache: { config: PiWorkConfig; mtimeMs: number; size: number } | undefined;
}

import type { RightBarButtonId, RightSideBarConfig } from "../shared/right-bar";
import { resolveSessionBoundAlignment } from "../shared/right-bar";
import { parseTips } from "../shared/useful-tips";
import { PANEL_TAB_SPEC_BY_KIND } from "../shared/panelTabs";

const CONFIGURABLE_BUTTON_IDS: readonly RightBarButtonId[] = Object.keys(PANEL_TAB_SPEC_BY_KIND) as RightBarButtonId[];

function defaultRightSideBar(): RightSideBarConfig {
  const out: RightSideBarConfig = { session_bound_alignment: "bottom" };
  for (const id of CONFIGURABLE_BUTTON_IDS) out[id] = true;
  return out;
}

const DEFAULT_RIGHT_SIDE_BAR: RightSideBarConfig = defaultRightSideBar();

const DEFAULT_SUGGESTED_PROMPT: SuggestedPromptConfig = {
  enabled: true,
  model: null,
};

function parseSuggestedPrompt(raw: unknown): SuggestedPromptConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_SUGGESTED_PROMPT };
  }
  const obj = raw as Record<string, unknown>;
  const modelRaw = obj.model;
  const model =
    modelRaw && typeof modelRaw === "object" && !Array.isArray(modelRaw) ? (modelRaw as Record<string, unknown>) : null;
  const provider = typeof model?.provider === "string" ? model.provider.trim() : "";
  const modelId = typeof model?.modelId === "string" ? model.modelId.trim() : "";
  return {
    enabled: obj.enabled !== false,
    model: provider && modelId ? { provider, modelId } : null,
  };
}

function parseTextSelectionToolbar(raw: unknown): TextSelectionToolbarConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { enabled: true };
  return { enabled: (raw as Record<string, unknown>).enabled !== false };
}

const DEFAULT_ASSISTANT: AssistantConfig = { sidebar_entry: false };

function parseAssistant(raw: unknown): AssistantConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_ASSISTANT };
  return { sidebar_entry: (raw as Record<string, unknown>).sidebar_entry === true };
}

const DEFAULT_EXPERIMENTAL: ExperimentalConfig = {
  open_management: true,
  mcp_services: true,
};

function parseExperimental(raw: unknown): ExperimentalConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_EXPERIMENTAL };
  const obj = raw as Record<string, unknown>;
  return {
    open_management:
      typeof obj.open_management === "boolean" ? obj.open_management : DEFAULT_EXPERIMENTAL.open_management,
    mcp_services: typeof obj.mcp_services === "boolean" ? obj.mcp_services : DEFAULT_EXPERIMENTAL.mcp_services,
  };
}

const DEFAULT_CONFIG: PiWorkConfig = {
  agent_language: { language: "en" },
  right_side_bar: { ...DEFAULT_RIGHT_SIDE_BAR },
  append_system: { enabled: true },
  load_pi_docs: true,
  text_selection_toolbar: { enabled: true },
  file_viewer: {
    max_size_mb: { ...FILE_VIEWER_DEFAULT_MAX_SIZE_MB },
  },
  ui_sounds: {
    enabled: true,
    masterVolume: 0.45,
    events: { ...DEFAULT_UI_SOUND_EVENTS },
  },
  cwd_icons: {},
  cwd_aliases: {},
  disabled_skills: {},
  network_proxy: { enabled: false, url: "", no_proxy: "" },
  suggested_prompt: { ...DEFAULT_SUGGESTED_PROMPT },
  memory: { enabled: false, rhythm: DEFAULT_MEMORY_DREAM_RHYTHM, cron: DEFAULT_MEMORY_DREAM_CRON },
  visual_replies: { enabled: true },
  assistant: { ...DEFAULT_ASSISTANT },
  experimental: { ...DEFAULT_EXPERIMENTAL },
  new_session_sandbox: { ...DEFAULT_SANDBOX_POLICY },
  tips: null,
  wallpaper: { images: [], active: null, intensity: WALLPAPER_INTENSITY.default },
};

const RESERVED_RIGHT_SIDEBAR_KEYS: ReadonlySet<string> = new Set(["order", "session_bound_alignment"]);

const RETIRED_RIGHT_SIDEBAR_KEYS: ReadonlySet<string> = new Set(["canvas", "json"]);

function legacyRightSideBarKeys(obj: Record<string, unknown>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value !== "boolean") continue;
    if (RESERVED_RIGHT_SIDEBAR_KEYS.has(key)) continue;
    if (RETIRED_RIGHT_SIDEBAR_KEYS.has(key)) continue;
    if ((CONFIGURABLE_BUTTON_IDS as readonly string[]).includes(key)) continue;
    out[key] = value;
  }
  return out;
}

export function mergeRightSideBar(
  stored: RightSideBarConfig | undefined,
  incoming: RightSideBarConfig,
): RightSideBarConfig {
  return { ...stored, ...incoming };
}

function parseRightSideBar(raw: unknown): RightSideBarConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_RIGHT_SIDE_BAR };
  const obj = raw as Record<string, unknown>;
  const out: RightSideBarConfig = { ...DEFAULT_RIGHT_SIDE_BAR, ...legacyRightSideBarKeys(obj) };
  for (const id of CONFIGURABLE_BUTTON_IDS) {
    const v = obj[id];
    if (typeof v === "boolean") out[id] = v;
  }
  if (Array.isArray(obj.order)) {
    const arr: RightBarButtonId[] = [];
    for (const item of obj.order) {
      if (typeof item === "string") arr.push(item as RightBarButtonId);
    }
    if (arr.length > 0) out.order = arr;
  }
  if (typeof obj.session_bound_alignment === "string") {
    out.session_bound_alignment = resolveSessionBoundAlignment(obj.session_bound_alignment);
  }
  return out;
}

function parseAppendSystem(raw: unknown): AppendSystemConfig {
  if (!raw || typeof raw !== "object") return { enabled: true };
  const obj = raw as Record<string, unknown>;
  return { enabled: obj.enabled !== false };
}

function parseMemory(raw: unknown): MemoryConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_CONFIG.memory };
  const obj = raw as Record<string, unknown>;
  const cron = typeof obj.cron === "string" && obj.cron.trim() !== "" ? obj.cron.trim() : DEFAULT_MEMORY_DREAM_CRON;
  return {
    enabled: obj.enabled === true,
    rhythm: isMemoryDreamRhythm(obj.rhythm) ? obj.rhythm : DEFAULT_MEMORY_DREAM_RHYTHM,
    cron,
  };
}

function parseAgentLanguage(raw: unknown): AgentLanguageConfig {
  const language = (raw as Record<string, unknown> | null)?.language;
  return { language: language === "zh" ? "zh" : "en" };
}

function parseWallpaper(raw: unknown): WallpaperConfig {
  const fallback: WallpaperConfig = { images: [], active: null, intensity: WALLPAPER_INTENSITY.default };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const obj = raw as Record<string, unknown>;
  const intensityRaw = obj.intensity;
  const intensity =
    typeof intensityRaw === "number" && Number.isFinite(intensityRaw)
      ? Math.max(WALLPAPER_INTENSITY.min, Math.min(WALLPAPER_INTENSITY.max, Math.round(intensityRaw)))
      : fallback.intensity;
  const images = Array.isArray(obj.images) ? [...new Set(obj.images.filter(isWallpaperId))] : [];
  const active = isWallpaperId(obj.active) && images.includes(obj.active) ? obj.active : (images[0] ?? null);
  return { images, active, intensity };
}

function parseVisualReplies(raw: unknown): VisualRepliesConfig {
  const fallback = { ...DEFAULT_CONFIG.visual_replies };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const enabled = (raw as Record<string, unknown>).enabled;
  return { enabled: typeof enabled === "boolean" ? enabled : fallback.enabled };
}

function parseFileViewerMaxSizeMb(raw: unknown): FileViewerMaxSizeMb {
  const out: FileViewerMaxSizeMb = { ...FILE_VIEWER_DEFAULT_MAX_SIZE_MB };
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const kind of FILE_VIEWER_KINDS) {
    const val = obj[kind];
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    const { min, max } = FILE_VIEWER_LIMITS[kind];
    const rounded = Math.round(val);
    const clamped = Math.max(min, Math.min(max, rounded));
    if (clamped !== val) {
      log.warn("file_viewer.max_size_mb clamped", {
        kind,
        requested: val,
        applied: clamped,
        min,
        max,
      });
    }
    out[kind] = clamped;
  }
  return out;
}

function parseFileViewer(raw: unknown): FileViewerConfig {
  if (!raw || typeof raw !== "object") {
    return { max_size_mb: { ...FILE_VIEWER_DEFAULT_MAX_SIZE_MB } };
  }
  return { max_size_mb: parseFileViewerMaxSizeMb((raw as Record<string, unknown>).max_size_mb) };
}

function parseUiSounds(raw: unknown): UiSoundsConfig {
  const defaults = DEFAULT_CONFIG.ui_sounds;
  if (!raw || typeof raw !== "object") return { ...defaults, events: { ...defaults.events } };
  const obj = raw as Record<string, unknown>;

  const masterRaw = obj.masterVolume;
  let masterVolume = defaults.masterVolume;
  if (typeof masterRaw === "number" && Number.isFinite(masterRaw)) {
    masterVolume = Math.max(0, Math.min(1, masterRaw));
  }

  const events: Partial<Record<UiSoundEventId, string>> = {};
  const rawEvents = obj.events;
  if (rawEvents && typeof rawEvents === "object") {
    for (const id of UI_SOUND_EVENT_IDS) {
      const value = (rawEvents as Record<string, unknown>)[id];
      if (value === null) continue;
      if (typeof value === "string" && value.length > 0) events[id] = value;
    }
  }

  return {
    enabled: obj.enabled !== false,
    masterVolume,
    events: { ...defaults.events, ...events },
  };
}

function parseCwdIcons(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [cwd, icon] of Object.entries(obj)) {
    if (typeof icon === "string" && icon.length > 0) out[cwd] = icon;
  }
  return out;
}

function parseCwdAliases(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [cwd, alias] of Object.entries(obj)) {
    if (typeof alias === "string" && alias.trim().length > 0) out[cwd] = alias;
  }
  return out;
}

function parseNetworkProxy(raw: unknown): NetworkProxyConfig {
  const defaults = DEFAULT_CONFIG.network_proxy;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...defaults };
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    url: typeof obj.url === "string" ? obj.url.trim() : "",
    no_proxy: typeof obj.no_proxy === "string" ? obj.no_proxy.trim() : "",
  };
}

function parseDisabledSkills(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string[]> = {};
  for (const [cwd, paths] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(paths)) continue;
    const valid = paths.filter((path): path is string => typeof path === "string" && path.length > 0);
    if (valid.length > 0) out[cwd] = [...new Set(valid)];
  }
  return out;
}

function configDir(): string {
  return dataPath();
}

function configPath(): string {
  return join(configDir(), "config.yaml");
}

function ensureConfigDir(): void {
  mkdirSync(configDir(), { recursive: true });
}

function writeDefaultConfig(): PiWorkConfig {
  try {
    ensureConfigDir();
    writeFileSync(configPath(), dump(DEFAULT_CONFIG), "utf8");
    log.info("created default config", { path: configPath() });
  } catch (err) {
    log.error("failed to write default config", { error: String(err) });
  }
  return cacheConfig({ ...DEFAULT_CONFIG }, statConfig());
}

function statConfig(): { mtimeMs: number; size: number } | null {
  try {
    const stat = statSync(configPath());
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
}

function cacheConfig(config: PiWorkConfig, stat: { mtimeMs: number; size: number } | null): PiWorkConfig {
  globalThis.__piWorkConfigCache = stat ? { config, ...stat } : undefined;
  return config;
}

export function readConfig(): PiWorkConfig {
  const stat = statConfig();
  const cached = globalThis.__piWorkConfigCache;
  if (stat && cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.config;
  }
  try {
    const raw = readFileSync(configPath(), "utf8");
    const parsed = load(raw);

    if (!parsed || typeof parsed !== "object") {
      log.warn("config yaml parsed to non-object, resetting to defaults");
      return writeDefaultConfig();
    }

    const cfg = parsed as Record<string, unknown>;

    return cacheConfig(
      {
        right_side_bar: parseRightSideBar(cfg.right_side_bar),
        agent_language: parseAgentLanguage(cfg.agent_language),
        append_system: parseAppendSystem(cfg.append_system),
        load_pi_docs: typeof cfg.load_pi_docs === "boolean" ? cfg.load_pi_docs : true,
        text_selection_toolbar: parseTextSelectionToolbar(cfg.text_selection_toolbar),
        file_viewer: parseFileViewer(cfg.file_viewer),
        ui_sounds: parseUiSounds(cfg.ui_sounds),
        cwd_icons: parseCwdIcons(cfg.cwd_icons),
        cwd_aliases: parseCwdAliases(cfg.cwd_aliases),
        disabled_skills: parseDisabledSkills(cfg.disabled_skills),
        network_proxy: parseNetworkProxy(cfg.network_proxy),
        suggested_prompt: parseSuggestedPrompt(cfg.suggested_prompt),
        memory: parseMemory(cfg.memory),
        visual_replies: parseVisualReplies(cfg.visual_replies),
        assistant: parseAssistant(cfg.assistant),
        experimental: parseExperimental(cfg.experimental),
        new_session_sandbox: parseSandboxPolicy(cfg.new_session_sandbox),
        tips: parseTips(cfg.tips),
        wallpaper: parseWallpaper(cfg.wallpaper),
      },
      statConfig(),
    );
  } catch (err) {
    log.warn("failed to read config, resetting to defaults", { error: String(err) });
    return writeDefaultConfig();
  }
}

export function writeConfig(config: PiWorkConfig): PiWorkConfig {
  ensureConfigDir();
  writeFileSync(configPath(), dump(config), "utf8");
  log.info("config written", { path: configPath() });
  globalThis.__piWorkConfigCache = undefined;
  return config;
}
