import type { PanelMode } from "./panelTabs";

export interface MainViewParams {
  scheduler: undefined;
  modelsConfig: undefined;
  skills: undefined;
  channels: undefined;
  dingtalk: undefined;
  tokens: undefined;
  memory: undefined;
  openManagement: undefined;
  mcp: undefined;
}

export type MainViewKind = keyof MainViewParams;

export interface MainViewCommand {
  labelKey: string;
  keywords: readonly string[];
  id?: string;
}

export interface MainViewSpec<K extends MainViewKind = MainViewKind> {
  kind: K;
  navPriority: number;
  labelKey: string;
  commands?: readonly MainViewCommand[];
}

export const MAIN_VIEW_SPEC_BY_KIND = {
  scheduler: {
    kind: "scheduler",
    navPriority: 1,
    labelKey: "Scheduled tasks",
    commands: [
      {
        labelKey: "Open scheduled tasks",
        keywords: ["scheduler", "cron", "timer", "tasks", "schedule", "定时", "任务", "定时任务"],
      },
    ],
  },
  modelsConfig: {
    kind: "modelsConfig",
    navPriority: 2,
    labelKey: "Models config",
    commands: [
      {
        labelKey: "Open models config",
        keywords: ["models", "config", "providers", "api", "模型", "配置", "服务商"],
      },
    ],
  },
  skills: {
    kind: "skills",
    navPriority: 3,
    labelKey: "Skills management",
    commands: [
      {
        labelKey: "Open skills",
        keywords: ["skills", "skill", "extensions", "技能", "扩展"],
      },
    ],
  },
  channels: {
    kind: "channels",
    navPriority: 4,
    labelKey: "WeChat connections",
    commands: [
      {
        labelKey: "Open WeChat connections",
        keywords: ["wechat", "weixin", "connection", "channels", "im", "微信", "微信连接", "连接", "消息"],
      },
    ],
  },
  dingtalk: {
    kind: "dingtalk",
    navPriority: 5,
    labelKey: "DingTalk connections",
    commands: [
      {
        labelKey: "Open DingTalk connections",
        keywords: ["dingtalk", "ding", "dws", "connection", "connections", "钉钉", "钉钉连接", "连接"],
      },
    ],
  },
  tokens: {
    kind: "tokens",
    navPriority: 6,
    labelKey: "Token audit",
    commands: [
      {
        labelKey: "Open token audit",
        keywords: ["tokens", "token", "usage", "audit", "cost", "用量", "审计", "Token"],
      },
    ],
  },
  memory: {
    kind: "memory",
    navPriority: 7,
    labelKey: "Memory management",
    commands: [
      {
        labelKey: "Open memory management",
        keywords: ["memory", "memories", "index", "记忆", "记忆管理"],
      },
    ],
  },
  openManagement: {
    kind: "openManagement",
    navPriority: 8,
    labelKey: "Open management",
    commands: [
      {
        labelKey: "Open management",
        keywords: [
          "open management",
          "open api",
          "api",
          "token",
          "curl",
          "h5",
          "开放",
          "开放管理",
          "开放接口",
          "接口",
        ],
      },
    ],
  },
  mcp: {
    kind: "mcp",
    navPriority: 9,
    labelKey: "MCP services",
    commands: [
      {
        labelKey: "Open MCP services",
        keywords: ["mcp", "server", "servers", "tools", "服务", "服务器", "工具"],
      },
    ],
  },
} as const satisfies { [K in MainViewKind]: MainViewSpec<K> };

export const MAIN_VIEW_SPECS: readonly MainViewSpec[] = Object.values(MAIN_VIEW_SPEC_BY_KIND).sort(
  (a, b) => a.navPriority - b.navPriority,
);

export const MAIN_VIEW_KINDS: readonly MainViewKind[] = MAIN_VIEW_SPECS.map((spec) => spec.kind);

export type MainViewState =
  | { active: "chat" }
  | { active: MainViewKind; returnPanelMode: PanelMode };

export type MainViewAction =
  | { type: "enter"; kind: MainViewKind; panelMode: PanelMode }
  | { type: "back" }
  | { type: "toggle"; kind: MainViewKind; panelMode: PanelMode }
  | { type: "activate_chat" };

export function createMainViewState(): MainViewState {
  return { active: "chat" };
}

export function mainViewReducer(
  state: MainViewState,
  action: MainViewAction,
): MainViewState {
  switch (action.type) {
    case "enter":
      return { active: action.kind, returnPanelMode: action.panelMode };
    case "back":
    case "activate_chat":
      return { active: "chat" };
    case "toggle":
      if (selectToggleExits(state, action.kind)) return { active: "chat" };
      return { active: action.kind, returnPanelMode: action.panelMode };
  }
}

export function selectMainViewKind(state: MainViewState): MainViewKind | null {
  return state.active === "chat" ? null : state.active;
}

export function selectToggleExits(state: MainViewState, kind: MainViewKind): boolean {
  return state.active === kind;
}
