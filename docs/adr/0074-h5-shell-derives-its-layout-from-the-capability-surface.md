# ADR-0074: H5 页面把能力面翻成布局配置，运行期数据另开一条只读路由

Date: 2026-11

## 状态

Accepted。落地 ADR-0069 的 H5 一侧，补充 ADR-0071（布局配置）、ADR-0072（会话数据源）。

## 背景

外壳与会话数据源抽出来之后，H5 页面要接上最后一节：读服务端下发的能力面，拼出与网页端同构的界面，并在没有登录态的前提下拿到状态栏需要的运行期数据。

两个问题必须在动手前定下来：能力面到布局配置的换算放在哪里，以及状态栏数据从哪里来。

## 决策

- **换算是一个纯函数**：`lib/shared/h5-shell-layout.ts` 的 `deriveH5ShellConfig(surface)` 把能力面翻成外壳配置——布局（区域集合按 `SHELL_DESKTOP_LAYOUT` 的固定顺序取子集，尺寸与断点原样继承）、状态栏条目（按 `machine` / `git` / `usage` 的固定顺序过滤）、侧栏范围、动作开关、会话档位。页面只读这份配置，没有 `isH5` 判断；桌面读 `SHELL_DESKTOP_LAYOUT`，两者走同一条 `ShellLayout` 渲染路径。
- **能力面在服务端只有一处产出**：`h5SurfaceOf(slug)`（`lib/server/open-management/h5-surface.ts`）被 `GET /api/h5/<slug>/surface` 与 `app/h5/[slug]/page.tsx` 共用，页面在服务端拿到与路由返回完全一致的形状，不需要二次请求，也不复制推导逻辑。slug 无效时 proxy 已经改写到 `/h5/unavailable`，页面只保留一条兜底。
- **运行期数据不进能力面**：能力面是配置时刻定死的，用量、分支、机器是运行期变化的，因此新增 `GET /api/h5/<slug>/status-bar?instance=`，只回答属于这一个 cwd 和这一段对话的三件事：机器 os/shell、该 cwd 的 git 摘要、该实例绑定会话的用量（含其子代理）。并发会话数、频道数、今日成本不出现在响应里，页面也无从读到。桌面 `/api/status-bar` 与它共用 `lib/server/status-bar.ts` 的机器与 git 读取，避免两份实现。
- **输入框能力用显式开关关掉，不用运行环境判断**：`ChatInput` 增加 `attachFiles` / `voiceInputEnabled` / `slashMenu`（默认全开），`ChatWindow` 增加 `attachFiles` / `voiceInputEnabled` / `slashMenu` / `dragDrop` / `notifyChannels` / `permissionCard`（默认与桌面现状一致）。H5 从 `config.actions` 取值，桌面的默认值保持原样。`notifyChannels` 与能力面无关——频道是全局概念，H5 通道没有它，所以 H5 恒关。
- **确认卡片由对话区自己渲染**：`permissionCard` 打开时，`ChatWindow` 用会话数据源的 `pendingPermission` / `permissionTimedOut` 渲染 `PermissionDialog`（只给「允许一次」与「拒绝」）。桌面仍走全局确认队列，`permissionCard` 默认关。
- **`ChatWindow` 不再强制要求 `ConfirmProvider`**：`useOptionalConfirm` 在没有 Provider 时返回「拒绝」，H5 因此不必挂 `ConfirmProvider`（ADR-0069 的 Provider 白名单）。

## 后果

- 增删一个 H5 区域等于改服务端的区域白名单，前端不动。
- 能力面与布局配置的差异由纯单元测试守住（`tests/unit/h5-shell-layout.test.ts`）；H5 数据源的外部接口由契约测试守住（`tests/unit/h5-session-source.test.ts`）；状态栏路由用临时 `PI_WORK_DATA_DIR` 与 mock 掉 git / 用量来源测（`tests/unit/h5-status-bar-route.test.ts`）。
- 状态栏的分支按钮在 H5 里仍是可点的按钮但没有行为（按钮点击交给后续的面板工作），机器项不再是终端开关而只是文字——`onToggleTerminal` 不传即降级为纯文本。
- 侧栏的 `explorer` 开关让 H5 只列会话不列文件树；文件树与 git 面板仍是能力面允许的 kind，等右侧面板接上后再开。
- 能力面里的 `canRenameSession` / `canDeleteSession` 目前没有接到侧栏会话行的菜单上，H5 里两者恒为假，后续接面板工作时一并处理。
