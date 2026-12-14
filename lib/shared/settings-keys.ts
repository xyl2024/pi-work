import type {
  AgentLanguageConfig,
  AppendSystemConfig,
  AssistantConfig,
  ExperimentalConfig,
  MemoryConfig,
  VisualRepliesConfig,
  NetworkProxyConfig,
  PiWorkConfig,
  SuggestedPromptConfig,
  TextSelectionToolbarConfig,
  UiSoundsConfig,
  WallpaperConfig,
} from "./config-types";
import type { FileViewerConfig } from "./file-viewer-limits";
import type { RightSideBarConfig } from "./right-bar";
import type { SandboxPolicy } from "./sandbox-policy";

export const SETTINGS_OWNED_KEYS = [
  "agent_language",
  "right_side_bar",
  "append_system",
  "load_pi_docs",
  "text_selection_toolbar",
  "file_viewer",
  "ui_sounds",
  "network_proxy",
  "suggested_prompt",
  "memory",
  "visual_replies",
  "assistant",
  "experimental",
  "new_session_sandbox",
  "tips",
] as const satisfies readonly (keyof PiWorkConfig)[];

export type SettingsOwnedKey = (typeof SETTINGS_OWNED_KEYS)[number];

export type SettingsPatch = Partial<{
  agent_language: AgentLanguageConfig;
  right_side_bar: RightSideBarConfig;
  append_system: AppendSystemConfig;
  load_pi_docs: boolean;
  text_selection_toolbar: TextSelectionToolbarConfig;
  file_viewer: FileViewerConfig;
  ui_sounds: UiSoundsConfig;
  network_proxy: NetworkProxyConfig;
  suggested_prompt: SuggestedPromptConfig;
  memory: MemoryConfig;
  visual_replies: VisualRepliesConfig;
  assistant: AssistantConfig;
  experimental: ExperimentalConfig;
  new_session_sandbox: SandboxPolicy;
  tips: string[] | null;
  wallpaper: WallpaperConfig;
}>;

const OWNED_KEY_SET: ReadonlySet<string> = new Set(SETTINGS_OWNED_KEYS);

export function isSettingsOwnedKey(key: string): key is SettingsOwnedKey {
  return OWNED_KEY_SET.has(key);
}
