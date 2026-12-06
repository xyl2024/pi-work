# ADR-0064: 可视化回复照抄 dsh-Go，以 pi-work-ui 围栏块承载

Date: 2026-06

## 状态

Superseded（真源与提示注入部分由 ADR-0115 取代；围栏块作为 legacy 仍按本文的显示行为运行）。

## 背景

要给 Pi Work 加「可视化回复」能力，要求完全照抄 dsh-Go 的做法并可开关。dsh-Go 的方案是：设置里一个布尔开关（默认开），开启时在托管的 AGENTS.md / 系统提示里写一段「可视化回复」说明；agent 在回复里写 ` ```dsh-ui ` 围栏代码块（单个 JSON 组件树），App 把它渲染成卡片；options/confirm 被点按后，以一条以 `[dsh-ui reply]` 开头的普通用户消息把选择发回去。没有专门的通道、没有存交互状态。

## 决策

- 机制逐条对应，命名换成 pi-work：围栏语言为 `pi-work-ui`，回执标记为 `[pi-work-ui reply]`；支持的 10 种 type（stack、row、text、metric、chart、compare、steps、callout、options、confirm）、限额（children 16 / series 6 / points 60 / options 8 / steps 12 / compare 4 项 8 行 / 单块 16 KiB）与宽松解析（tone 与 chart kind 别名、compare rows 写成对象、空行截断 + 小字提示）都按 dsh-Go 的解析器 `dsh_ui_model.dart` 等价实现，真源是 `lib/shared/pi-work-ui.ts`。
- 开关是配置项 `visual_replies.enabled`（默认开），放在设置弹窗 Agent 组的新分区「可视化回复」；持久化走 `config.yaml`，与 memory 等同构。
- 提示注入不走托管的 AGENTS.md（那是 pi coding agent 的地盘），而是沿用 append-system 组装链：`composeAppendSystemPrompt` / `composeOverrideSystemPrompt` 增加 `uiBlock` 参数，rpc-manager 在 `visual_replies.enabled` 时传入 `PI_WORK_UI_SYSTEM_PROMPT_BLOCK`。区块内自带字段表，不依赖随包技能（dsh-Go 的 dsh-go-ui 技能与其 AGENTS.md 指引并不一致，这里不复制这个缺口）。
- 渲染拦截点只在主聊天路径的 `useMarkdownComponents`（`lang === "pi-work-ui"`），与 mermaid / echarts / diff 同一 if 链；分支查看器、文件预览等其他 markdown 渲染点不拦截，照旧显示原始代码块。
- options/confirm 点击后把 `[pi-work-ui reply]` 文本经 `handleSend` 作为普通 prompt 发回；发送通道用 message-view 的新 context（`PiWorkUiReplyProvider`）从 ChatWindow 传下去，拿不到通道的渲染点（H5 只读、分支查看、流式中）控件自然禁用。交互状态用组件本地 state（已点即禁用），不在会话里持久化——刷新后恢复可点，这与 dsh-Go「不另存状态」的取舍一致但更弱，接受。
- 解析失败降级：流式未闭合出骨架；不合法/未知 type 出「格式有误」卡（原始 JSON + 「让它重发」按钮，点按即发修正请求）；单块超 16 KiB 整块降级。

## 后果

- 点击选择是普通消息，agent 是否「看懂」完全靠提示区块里的协议说明；没有服务端校验。
- 已点状态不持久化：重开页面同一张卡的按钮恢复可点，再点会再发一条选择消息。
- 其他 markdown 渲染点（分支摘要、文件预览、compaction divider）里的 pi-work-ui 块不会被渲染成卡片，只会是普通代码块；与 dsh-Go 的网页版行为一致。
