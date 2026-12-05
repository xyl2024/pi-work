# ADR-0072: 对话区只认一份会话数据源 interface

对话区（`components/chat/ChatWindow.tsx`）与输入框（`ChatInput.tsx`）今天直接伸手进六处全局：`hooks/useAgentSession`（会话与动作）、`hooks/streamingMessageStore`（按标签键取流式增量）、`hooks/sessionUiStore`（上下文用量与用量统计，同时把中止 / 权限切换登记进命令面板）、`hooks/askUserQuestionsStore`（提问面板）、`hooks/settingsStore`（选区工具条）、以及 `tabId` 作为流式键与登记键。后果不是风格问题：想复用同一套对话区就必须复制它的取数与动作接线，于是 H5 页面只能自成一套对话视图（ADR-0069 要消灭的那份）；而「哪个标签在前台」「草稿」「跨标签待发文本」这些工作区概念混在里面，谁想接第二个入口都得先学会多标签。

**我们决定**给对话区一份只覆盖**单会话**的数据源 interface：`lib/shared/session-source.ts` 的 `SessionSource`，由入口各自实现，对话区只认它。

- **状态与动作按会话走**：`getState()` 给出 `SessionSourceState`（消息、`entryIds` / 时间戳、压缩点与模型变更点、在飞工具结果、活动叶子、流式态、运行态、阶段、重试信息、排队条数、载入错误与运行错误、结束态、待确认权限与超时、模型与白名单及思考档位、权限档位、工具选择、提问面板待答、上下文用量与用量统计）；动作是 `send` / `sendQueued` / `abort` / `respondPermission` / `selectModel` / `selectThinkingLevel` / `selectTools` / `ensureTools` / `setPermissionMode` / `navigate` / `compact` / `switchSession` / `createSession`。`send` 返回「这次派发是否被接受」，因为调用方（待发文本接力、输入框）要靠它决定是否回滚。
- **流式增量是第二个订阅**：`source.streaming` 是 `SessionStreamingReader`（`subscribe` + `getSnapshot`），与状态订阅分开。流式快照按帧率写、只影响订阅它的那几个组件；状态订阅只在会话状态真的变了时才响。把两者合成一个快照会让每个流式帧重渲染整个对话区。
- **能力有无写在 interface 上，不是空实现**：`selectThinkingLevel` / `selectTools` / `ensureTools` / `setPermissionMode` / `navigate` / `compact` 是可选成员。实现不提供就意味着「这个入口没有这档能力」，`ChatWindow` 见到缺席就不渲染对应入口（思考档位固定取 `surface.session.thinkingLevel`，工具集固定由通道配置决定），也不在对话区里判断运行环境。空实现的 no-op 会让点了没反应的按钮继续留着，所以禁止。
- **工作区概念不进 interface**：`tabId` / 是否前台 / 草稿 / 跨标签待发文本 / 多标签迁移统统留在调用方。桌面实现把这些当参数（`controllerId`、`isActive`），`switchSession` / `createSession` 交给调用方提供的「开标签」「新对话」回调——它们是工作区动作，只是恰好被会话动作语义命名。
- **DOM 句柄由 interface 交出来**：`source.handles` 给滚动容器、消息末尾、最后一条用户消息与「发送后待滚到用户消息」这个闩。这几根 ref 必须由发出 `send` 的一方写入、由渲染消息的一方读取，跨过 interface 边界才能保持「发送即滚动」，因此显式列出而不是藏进状态。
- **桌面实现是 hook 参数进、store 对象出**：`lib/client/desktop-session-source.ts` 的 `useDesktopSessionSource(options)` 包 `useAgentSession`、`useSessionUiState`、`usePendingAskUserQuestions`、`useStreamingMessage` 系列与 `useSuggestedPrompt`，产出一个稳定引用的 `SessionSource`；纯派生部分 `deriveDesktopSessionSourceState` 单独可测。与 `createH5ChatStore` 同构，H5 实现照同一形状写。命令面板的中止 / 权限登记（`setAgentControls`）也搬进这份 adapter，因为它是「哪个标签在前台」的联动，属于工作区一侧。
- **行为零变化**：本决策只换取数路径，不改任何动作语义。桌面 adapter 的每个方法逐条转发到既有 hook 的对应能力，流式仍走原来的帧率写入路径，设置项（选区工具条）改由外壳以 prop 传入。

## Considered options

- **让对话区接受一堆回调（`onSend` / `onAbort` / …）。** 那其实就是今天的 `ChatInput` 形状，只是从「props 很多」变成「props 更多」：没有状态订阅的边界，第二个入口仍要重写整套取数，测试也只能测 UI。
- **让对话区继续直接 import 全局 store，只在 H5 侧另写一份。** 这正是当前成本：每次改对话区都要同步第二份。
- **把流式快照并进状态快照。** interface 更小，但流式增量每帧一次通告，整棵对话区跟着重渲染；今天刻意分成两个 store 就是为了避开这一点。
- **给 interface 一个 `tabId` 之类的「消费者标识」。** 桌面侧需要一个键去取流式条目与登记表项，但把它放进 interface 就把多标签写成了所有入口的共同前提；桌面实现自己在 adapter 内构造键即可。
- **把 DOM ref 藏起来，用「滚动信号」代替。** 信号会晚一帧到达，而滚动跟随是在消息数变化的同一次 effect 里消费这个闩的，晚一帧就会漏掉「发送后滚到用户消息」。

## Consequences

- 对话区与输入框不再 import 任何会话、流式、设置相关的全局 store；新增入口（H5、未来的嵌入形态）只需要实现 `SessionSource`，复用同一套对话区与输入框。
- `SessionSourceState` 的字段是「单会话视图需要什么」的清单，不是 `UseAgentSessionResult` 的照抄：工作区字段（`tabId`、`isActive`、草稿、待发文本）没有对应项，`ended` / `queuedCount` / `pendingPermission` / `permissionTimedOut` 这些桌面今天没有的概念有位置但恒为默认值（桌面错误另见：`error` 是载入错误，`runtimeError` 是运行错误，`sessionSourceError` 先报前者）。
- 桌面侧的行为逐条保持：发送失败照旧回滚并置运行错误、排队（follow-up）仍是输入框内的本地队列、steer 走 `sendQueued`、中止 / 权限 / 模型 / 思考档位 / 工具 / 压缩 / 分支跳转仍转发到原 hook 能力，流式仍按原键与帧率写。
- 契约测试的 seam 收成一个：`tests/unit/session-source.test.ts` 用假 store（假 port）驱动桌面实现的 external interface，钉住发送 → 流式 → 结束的状态迁移、运行中不重复派发、排队发送、中止、权限应答、切会话与新建会话的动作序列、错误与结束态的判定、以及快照引用稳定与两个订阅互不牵连。不渲染 React。
- 可选动作让「有哪些入口」由实现决定：桌面实现给全，H5 实现只给 `send` / `sendQueued` / `abort` / `respondPermission` / `selectModel` / `switchSession` / `createSession`，因此同一个 `ChatWindow` 在 H5 下自然少掉思考档位、工具集、权限开关、压缩与分支跳转。
- 权限应答在桌面实现里仍是「发 `permission_decision` 到 `/api/agent/<id>`」，但桌面 UI 的确认卡片仍由全局权限队列渲染（多标签共用），对话区不参与；H5 实现在此位置上渲染自己的确认卡片与 60 秒超时。

**参见**：ADR-0069「H5 页面复用完整外壳与由服务端下发的能力面」（本决策服务的 spec）、ADR-0024「client 模块契约测试用假 adapter 驱动 external interface」、ADR-0040「代码里不写注释」（本决策的取舍记在这里而不是源码里）。

## 修订 2026-12（提问变成卡片）

接口形状没变，但上面那三处提到提问的措辞已过期：`hooks/askUserQuestionsStore` 不再存在，待答只由 `hooks/askUserQuestionsPendingStore` 投影工具调用 id 与会话，问题本身来自会话历史归约；`SessionSourceState` 里对应的是两份映射（历史归约出的卡片、本地乐观答案），不再是一个「提问面板待答」布尔；动作多一个可选的「提交答案」，H5 实现给的是一个直接报错的实现（ADR-0100）。
