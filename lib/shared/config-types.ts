import type { FileViewerConfig } from "./file-viewer-limits";
import type { MemoryDreamRhythm } from "./memory-dream-schedule";
import type { RightSideBarConfig } from "./right-bar";
import type { SandboxPolicy } from "./sandbox-policy";

export type AgentLanguage = "en" | "zh";

export interface AgentLanguageConfig {
  language: AgentLanguage;
}

export interface AppendSystemConfig {
  enabled: boolean;
}

export interface MemoryConfig {
  enabled: boolean;
  rhythm: MemoryDreamRhythm;
  cron: string;
}

export interface VisualRepliesConfig {
  enabled: boolean;
}

export interface AssistantConfig {
  sidebar_entry: boolean;
}

export interface WallpaperConfig {
  images: string[];
  active: string | null;
  intensity: number;
}

export interface ExperimentalConfig {
  open_management: boolean;
  mcp_services: boolean;
}

export interface TextSelectionToolbarConfig {
  enabled: boolean;
}

export const ALWAYS_BYPASS_HOSTS = ["localhost", "127.0.0.1", "::1"] as const;

export interface NetworkProxyConfig {
  enabled: boolean;
  url: string;
  no_proxy: string;
}

export interface SuggestedPromptModel {
  provider: string;
  modelId: string;
}

export interface SuggestedPromptConfig {
  enabled: boolean;
  model: SuggestedPromptModel | null;
}

export interface PiWorkConfig {
  agent_language: AgentLanguageConfig;
  right_side_bar: RightSideBarConfig;
  append_system: AppendSystemConfig;
  load_pi_docs: boolean;
  text_selection_toolbar: TextSelectionToolbarConfig;
  file_viewer: FileViewerConfig;
  ui_sounds: UiSoundsConfig;
  cwd_icons: Record<string, string>;
  cwd_aliases: Record<string, string>;
  disabled_skills: Record<string, string[]>;
  network_proxy: NetworkProxyConfig;
  suggested_prompt: SuggestedPromptConfig;
  memory: MemoryConfig;
  visual_replies: VisualRepliesConfig;
  assistant: AssistantConfig;
  experimental: ExperimentalConfig;
  new_session_sandbox: SandboxPolicy;
  tips: string[] | null;
  wallpaper: WallpaperConfig;
}

export const WALLPAPER_INTENSITY = { min: 0, max: 100, default: 70 } as const;

export const WALLPAPER_DIR = "wallpapers";

export const WALLPAPER_MAX_IMAGES = 12;

export const WALLPAPER_ID_PATTERN = /^[a-z0-9-]{8,64}\.webp$/;

export function isWallpaperId(value: unknown): value is string {
  return typeof value === "string" && WALLPAPER_ID_PATTERN.test(value);
}

export const WALLPAPER_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export const WALLPAPER_UPLOAD_ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const UI_SOUND_EVENT_IDS = [
  "toast_success",
  "toast_error",
  "toast_info",
  "agent_success",
  "agent_failure",
  "ask_user_questions",
  "permission_request",
  "celebrate",
] as const;

export type UiSoundEventId = (typeof UI_SOUND_EVENT_IDS)[number];

export type SoundId = string;

export interface UiSoundsConfig {
  enabled: boolean;
  masterVolume: number;
  events: Partial<Record<UiSoundEventId, string>>;
}
