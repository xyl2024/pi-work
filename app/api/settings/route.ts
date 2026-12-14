import { NextResponse } from "next/server";
import { mergeRightSideBar, readConfig, writeConfig } from "@/lib/server/config";
import { applyNetworkProxy, checkProxyUrl } from "@/lib/server/network-proxy";
import { FILE_VIEWER_LIMITS, FILE_VIEWER_KINDS } from "@/lib/shared/file-viewer-limits";
import {
  UI_SOUND_EVENT_IDS,
  WALLPAPER_INTENSITY,
  WALLPAPER_MAX_IMAGES,
  isWallpaperId,
} from "@/lib/shared/config-types";
import type { PiWorkConfig } from "@/lib/shared/config-types";
import { isSettingsOwnedKey } from "@/lib/shared/settings-keys";
import { SANDBOX_POLICY_FIELD_SHAPE, isSandboxPolicy, type SandboxPolicy } from "@/lib/shared/sandbox-policy";
import {
  DEFAULT_MEMORY_DREAM_CRON,
  isMemoryDreamRhythm,
  memoryDreamCronAccepted,
} from "@/lib/shared/memory-dream-schedule";
import { rescheduleMemoryDreams, serverTimezone } from "@/lib/server/memory-dream-schedule-runtime";
import { tipsValidationError } from "@/lib/shared/useful-tips";
import { createLogger, elapsedMs } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

const log = createLogger("api/settings");

function validateFileViewerMaxSizeMb(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "file_viewer.max_size_mb must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  for (const kind of FILE_VIEWER_KINDS) {
    const val = obj[kind];
    if (val === undefined) continue;
    if (
      typeof val !== "number" ||
      !Number.isFinite(val) ||
      !Number.isInteger(val) ||
      val < FILE_VIEWER_LIMITS[kind].min ||
      val > FILE_VIEWER_LIMITS[kind].max
    ) {
      const { min, max } = FILE_VIEWER_LIMITS[kind];
      return {
        ok: false,
        error: `file_viewer.max_size_mb.${kind} must be an integer between ${min} and ${max} (MB)`,
      };
    }
  }
  return { ok: true };
}

function validateFileViewer(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "file_viewer must be an object" };
  }
  return validateFileViewerMaxSizeMb((raw as Record<string, unknown>).max_size_mb);
}

function validateNetworkProxy(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "network_proxy must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== undefined && typeof obj.enabled !== "boolean") {
    return { ok: false, error: "network_proxy.enabled must be a boolean" };
  }
  if (obj.no_proxy !== undefined && typeof obj.no_proxy !== "string") {
    return { ok: false, error: "network_proxy.no_proxy must be a string" };
  }
  const urlCheck = checkProxyUrl(obj.url);
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
  if (obj.enabled === true && !urlCheck.url) {
    return { ok: false, error: "network_proxy.url is required when the proxy is enabled" };
  }
  return { ok: true };
}

function validateSuggestedPrompt(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "suggested_prompt must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== undefined && typeof obj.enabled !== "boolean") {
    return { ok: false, error: "suggested_prompt.enabled must be a boolean" };
  }
  if (obj.model === undefined || obj.model === null) return { ok: true };
  if (!obj.model || typeof obj.model !== "object" || Array.isArray(obj.model)) {
    return { ok: false, error: "suggested_prompt.model must be an object or null" };
  }
  const model = obj.model as Record<string, unknown>;
  if (typeof model.provider !== "string" || !model.provider.trim()) {
    return { ok: false, error: "suggested_prompt.model.provider must be a non-empty string" };
  }
  if (typeof model.modelId !== "string" || !model.modelId.trim()) {
    return { ok: false, error: "suggested_prompt.model.modelId must be a non-empty string" };
  }
  return { ok: true };
}

function validateAgentLanguage(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "agent_language must be an object" };
  }
  const language = (raw as Record<string, unknown>).language;
  if (language !== undefined && language !== "en" && language !== "zh") {
    return { ok: false, error: 'agent_language.language must be "en" or "zh"' };
  }
  return { ok: true };
}

function validateMemory(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "memory must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== undefined && typeof obj.enabled !== "boolean") {
    return { ok: false, error: "memory.enabled must be a boolean" };
  }
  if (obj.rhythm !== undefined && !isMemoryDreamRhythm(obj.rhythm)) {
    return { ok: false, error: "memory.rhythm must be one of off, manual, scheduled" };
  }
  if (obj.cron !== undefined && typeof obj.cron !== "string") {
    return { ok: false, error: "memory.cron must be a string" };
  }
  const rhythm = isMemoryDreamRhythm(obj.rhythm) ? obj.rhythm : undefined;
  const cron = typeof obj.cron === "string" && obj.cron.trim() !== "" ? obj.cron : DEFAULT_MEMORY_DREAM_CRON;
  if (rhythm === "scheduled" && !memoryDreamCronAccepted(cron, serverTimezone())) {
    return { ok: false, error: "memory.cron must be a cron expression" };
  }
  return { ok: true };
}

function validateAssistant(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "assistant must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.sidebar_entry !== undefined && typeof obj.sidebar_entry !== "boolean") {
    return { ok: false, error: "assistant.sidebar_entry must be a boolean" };
  }
  return { ok: true };
}

function validateExperimental(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "experimental must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of ["open_management", "mcp_services"] as const) {
    if (obj[key] !== undefined && typeof obj[key] !== "boolean") {
      return { ok: false, error: `experimental.${key} must be a boolean` };
    }
  }
  return { ok: true };
}

function validateNewSessionSandbox(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!isSandboxPolicy(raw)) {
    return { ok: false, error: `new_session_sandbox must be ${SANDBOX_POLICY_FIELD_SHAPE}` };
  }
  return { ok: true };
}

function validateWallpaper(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "wallpaper must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.images !== undefined) {
    if (!Array.isArray(obj.images) || obj.images.some((id) => !isWallpaperId(id))) {
      return { ok: false, error: "wallpaper.images must be an array of wallpaper ids" };
    }
    if (obj.images.length > WALLPAPER_MAX_IMAGES) {
      return { ok: false, error: `wallpaper.images accepts at most ${WALLPAPER_MAX_IMAGES} images` };
    }
  }
  if (obj.active !== undefined && obj.active !== null && !isWallpaperId(obj.active)) {
    return { ok: false, error: "wallpaper.active must be a wallpaper id or null" };
  }
  if (obj.intensity !== undefined) {
    if (
      typeof obj.intensity !== "number" ||
      !Number.isFinite(obj.intensity) ||
      obj.intensity < WALLPAPER_INTENSITY.min ||
      obj.intensity > WALLPAPER_INTENSITY.max
    ) {
      return {
        ok: false,
        error: `wallpaper.intensity must be a number in [${WALLPAPER_INTENSITY.min}, ${WALLPAPER_INTENSITY.max}]`,
      };
    }
  }
  return { ok: true };
}

function validateTips(raw: unknown): { ok: true } | { ok: false; error: string } {
  const error = tipsValidationError(raw);
  return error ? { ok: false, error } : { ok: true };
}

function validateTextSelectionToolbar(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "text_selection_toolbar must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.enabled !== undefined && typeof obj.enabled !== "boolean") {
    return { ok: false, error: "text_selection_toolbar.enabled must be a boolean" };
  }
  return { ok: true };
}

function validateUiSounds(raw: unknown): { ok: true } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true };
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "ui_sounds must be an object" };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== "undefined" && typeof obj.enabled !== "boolean") {
    return { ok: false, error: "ui_sounds.enabled must be a boolean" };
  }
  if (typeof obj.masterVolume !== "undefined") {
    if (
      typeof obj.masterVolume !== "number" ||
      !Number.isFinite(obj.masterVolume) ||
      obj.masterVolume < 0 ||
      obj.masterVolume > 1
    ) {
      return { ok: false, error: "ui_sounds.masterVolume must be a number in [0, 1]" };
    }
  }
  const events = obj.events;
  if (events === undefined || events === null) return { ok: true };
  if (!events || typeof events !== "object") {
    return { ok: false, error: "ui_sounds.events must be an object" };
  }
  const eventObj = events as Record<string, unknown>;
  for (const key of Object.keys(eventObj)) {
    if (!(UI_SOUND_EVENT_IDS as readonly string[]).includes(key)) {
      return { ok: false, error: `ui_sounds.events has unknown event "${key}"` };
    }
    const value = eventObj[key];
    if (value !== null && typeof value !== "string") {
      return { ok: false, error: `ui_sounds.events.${key} must be a string or null` };
    }
  }
  return { ok: true };
}

export async function GET() {
  const startedAt = Date.now();
  try {
    const config = readConfig();
    log.info("settings read", { durationMs: elapsedMs(startedAt) });
    return NextResponse.json(config);
  } catch (error) {
    log.error("settings read failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const startedAt = Date.now();
  try {
    const rawBody = (await req.json()) as Record<string, unknown>;

    const body: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawBody)) {
      if (isSettingsOwnedKey(key)) body[key] = value;
    }
    if (body.file_viewer !== undefined) {
      const fileViewerCheck = validateFileViewer(body.file_viewer);
      if (!fileViewerCheck.ok) {
        log.warn("settings rejected: invalid file_viewer", {
          error: fileViewerCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: fileViewerCheck.error }, { status: 400 });
      }
    }

    if (body.ui_sounds !== undefined) {
      const uiSoundsCheck = validateUiSounds(body.ui_sounds);
      if (!uiSoundsCheck.ok) {
        log.warn("settings rejected: invalid ui_sounds", {
          error: uiSoundsCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: uiSoundsCheck.error }, { status: 400 });
      }
    }

    if (body.text_selection_toolbar !== undefined) {
      const textSelectionToolbarCheck = validateTextSelectionToolbar(body.text_selection_toolbar);
      if (!textSelectionToolbarCheck.ok) {
        log.warn("settings rejected: invalid text_selection_toolbar", {
          error: textSelectionToolbarCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: textSelectionToolbarCheck.error }, { status: 400 });
      }
    }

    if (body.suggested_prompt !== undefined) {
      const suggestedPromptCheck = validateSuggestedPrompt(body.suggested_prompt);
      if (!suggestedPromptCheck.ok) {
        log.warn("settings rejected: invalid suggested_prompt", {
          error: suggestedPromptCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: suggestedPromptCheck.error }, { status: 400 });
      }
    }

    if (body.network_proxy !== undefined) {
      const networkProxyCheck = validateNetworkProxy(body.network_proxy);
      if (!networkProxyCheck.ok) {
        log.warn("settings rejected: invalid network_proxy", {
          error: networkProxyCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: networkProxyCheck.error }, { status: 400 });
      }
    }

    if (body.agent_language !== undefined) {
      const agentLanguageCheck = validateAgentLanguage(body.agent_language);
      if (!agentLanguageCheck.ok) {
        log.warn("settings rejected: invalid agent_language", {
          error: agentLanguageCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: agentLanguageCheck.error }, { status: 400 });
      }
    }

    if (body.memory !== undefined) {
      const memoryCheck = validateMemory(body.memory);
      if (!memoryCheck.ok) {
        log.warn("settings rejected: invalid memory", {
          error: memoryCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: memoryCheck.error }, { status: 400 });
      }
    }

    if (body.new_session_sandbox !== undefined) {
      const newSessionSandboxCheck = validateNewSessionSandbox(body.new_session_sandbox);
      if (!newSessionSandboxCheck.ok) {
        log.warn("settings rejected: invalid new_session_sandbox", {
          error: newSessionSandboxCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: newSessionSandboxCheck.error }, { status: 400 });
      }
    }

    if (body.tips !== undefined) {
      const tipsCheck = validateTips(body.tips);
      if (!tipsCheck.ok) {
        log.warn("settings rejected: invalid tips", {
          error: tipsCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: tipsCheck.error }, { status: 400 });
      }
    }

    if (body.assistant !== undefined) {
      const assistantCheck = validateAssistant(body.assistant);
      if (!assistantCheck.ok) {
        log.warn("settings rejected: invalid assistant", {
          error: assistantCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: assistantCheck.error }, { status: 400 });
      }
    }

    if (body.wallpaper !== undefined) {
      const wallpaperCheck = validateWallpaper(body.wallpaper);
      if (!wallpaperCheck.ok) {
        log.warn("settings rejected: invalid wallpaper", {
          error: wallpaperCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: wallpaperCheck.error }, { status: 400 });
      }
    }

    if (body.experimental !== undefined) {
      const experimentalCheck = validateExperimental(body.experimental);
      if (!experimentalCheck.ok) {
        log.warn("settings rejected: invalid experimental", {
          error: experimentalCheck.error,
          durationMs: elapsedMs(startedAt),
        });
        return NextResponse.json({ error: experimentalCheck.error }, { status: 400 });
      }
    }

    const onDisk = readConfig();

    const isObject = (v: unknown): v is Record<string, unknown> =>
      Boolean(v) && typeof v === "object" && !Array.isArray(v);

    const next: PiWorkConfig = {
      ...onDisk,
      ...(isObject(body.agent_language)
        ? { agent_language: body.agent_language as unknown as PiWorkConfig["agent_language"] }
        : {}),
      ...(isObject(body.right_side_bar)
        ? {
            right_side_bar: mergeRightSideBar(
              onDisk.right_side_bar,
              body.right_side_bar as unknown as PiWorkConfig["right_side_bar"],
            ),
          }
        : {}),
      ...(isObject(body.append_system)
        ? { append_system: body.append_system as unknown as PiWorkConfig["append_system"] }
        : {}),
      ...(typeof body.load_pi_docs === "boolean" ? { load_pi_docs: body.load_pi_docs } : {}),
      ...(isObject(body.text_selection_toolbar)
        ? { text_selection_toolbar: body.text_selection_toolbar as unknown as PiWorkConfig["text_selection_toolbar"] }
        : {}),
      ...(isObject(body.file_viewer)
        ? { file_viewer: body.file_viewer as unknown as PiWorkConfig["file_viewer"] }
        : {}),
      ...(isObject(body.ui_sounds) ? { ui_sounds: body.ui_sounds as unknown as PiWorkConfig["ui_sounds"] } : {}),
      ...(isObject(body.network_proxy)
        ? { network_proxy: body.network_proxy as unknown as PiWorkConfig["network_proxy"] }
        : {}),
      ...(isObject(body.suggested_prompt)
        ? { suggested_prompt: body.suggested_prompt as unknown as PiWorkConfig["suggested_prompt"] }
        : {}),
      ...(isObject(body.memory)
        ? { memory: { ...onDisk.memory, ...(body.memory as Partial<PiWorkConfig["memory"]>) } }
        : {}),
      ...(isObject(body.visual_replies)
        ? { visual_replies: body.visual_replies as unknown as PiWorkConfig["visual_replies"] }
        : {}),
      ...(isObject(body.assistant) ? { assistant: body.assistant as unknown as PiWorkConfig["assistant"] } : {}),
      ...(isObject(body.experimental)
        ? { experimental: body.experimental as unknown as PiWorkConfig["experimental"] }
        : {}),
      ...(isObject(body.wallpaper)
        ? { wallpaper: { ...onDisk.wallpaper, ...(body.wallpaper as Partial<PiWorkConfig["wallpaper"]>) } }
        : {}),
      ...(isObject(body.new_session_sandbox)
        ? { new_session_sandbox: body.new_session_sandbox as unknown as SandboxPolicy }
        : {}),
      ...(body.tips === undefined ? {} : { tips: body.tips as unknown as PiWorkConfig["tips"] }),
    };

    writeConfig(next);
    applyNetworkProxy(next.network_proxy);
    if (isObject(body.memory)) rescheduleMemoryDreams();
    log.info("settings written", { durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ success: true });
  } catch (error) {
    log.error("settings write failed", { error, durationMs: elapsedMs(startedAt) });
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
