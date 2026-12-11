# 收尾：状态推送之外还剩哪些轮询，以及它们为什么留下

ADR-0147 定了轮询收敛的方向，ADR-0149–0156 把 `global` / `session` / `cwd` 三个主题、频道活动、后台作业与 H5 一处一处搬上了状态推送流。本篇是收尾：谁还留着轮询、留着的凭什么留、以及收编时删掉的东西。

**一、判定规则不是「删掉所有定时器」，而是「已迁移数据的路径上不许有」。** 已迁移数据的路径上，页面收到帧就是信号，收到之后自己去真相处重读——这条沿用 ADR-0152 的结论：帧只负责说「该重读了」，数字与行永远来自库。于是收编一处轮询的形态不是「把间隔调大」，而是把 `setInterval` 换成「订阅某个主题 + 每帧重读」。

按这条规则收编的四条：

- **状态栏快照。** `/api/status-bar` 保留下来，但只剩推不到的三个字段：`os`、`shell`、当前会话用量。`git`、`today`、`channels` 全部来自推送，端点不再起 git 子进程。它不再被定时调用：挂载时取一次，之后随 `global` 帧重取（会话用量与 today 是同一份 token 审计库，今日成本涨一格就是会话用量涨一格的同一个信号）。SSE 完全连不上时这三个字段仍是那次 HTTP 取到的值，git / today / channels 走 ADR-0149 的降权表达。
- **调度器任务列表。** `schedulerPanel` 在面板打开时订阅 `global` 主题，每来一帧重读 `/api/scheduled-tasks`。原来那套 2 秒 / 10 秒的档位（`lib/shared/scheduler-cadence.ts`、`SCHEDULER_POLL_MS`、`schedulerPollDelayMs`）连同只服务于它的 `runsVisible` 状态一起删除。
- **运行记录。** `SchedulerDetailPage` 同样随 `global` 帧重读 `runs`，原来按「有没有运行中的记录」在两档之间切换的判据消失。任务开跑与结束本来就会推一帧（`recordRunStart` / `recordRunEnd` 之后 `notifyStatus("global")`），运行记录的到点刷新因此比 2 秒轮询还快。
- **子代理任务列表。** 随 `session` 帧重读：子代理任务的状态迁移就是某个会话开始或结束，正是 `session` 主题推的东西。按钮弹出时另重读一次，避免「关着时收不到帧」导致打开即旧。

**二、页面可见性只剩一处定义。** 上面四条都交出了自己的 `document.hidden` 判断与 `visibilitychange` 监听：页面隐藏时 `lib/client/status-stream.ts` 关掉连接、不再有帧，也就不会有人重读；恢复可见时重连、首帧快照到达，四条在同一时刻被同一次重读补齐。守卫测试把 `document.hidden` 与 `visibilitychange` 限定在三个文件：`lib/client/status-stream.ts`；`components/sessions/SessionSidebar.tsx`（按本地日期边界重算「今天」，不是暂停轮询）；以及 `components/app-shell/AppShell.tsx`——它给 `/api/status-bar` 的请求挂 `AbortController`，页面隐藏与卸载时 abort 在飞请求，恢复可见时重取一次，不暂停任何定时器。

**三、只为轮询存在的端点被删掉。** `/api/sessions/running` 与 `/api/channels/[channelId]/activity` 的载荷已分别由 `session` 主题与 `global.channels[].activity` 推送，仓内再没有第二个消费者，两个 route 删除；提供数据的模块（`lib/shared/running-sessions.ts`、`lib/server/channels/activity.ts`）留着，它们现在是数据源的一部分。`/api/git` 与 `/api/h5/<slug>/git` 保留：前者仍是 Files 面板的文件级明细来源，后者是 H5 右侧 git diff 的明细来源，两者都不是摘要，也都不再被定时调用。

**四、兜底轮询只剩一套机制。** `global` 数据源原来那根裸 `setInterval` 换成 `createFallbackPoll`（与 `cwd` 同一条路，ADR-0153），定时器 `unref`，随最后一个订阅者离开停掉，测试与脚本进程不会再被它挂住；节奏做成 `createStatusSources({ fallbackPollMs })` 的可注入参数，默认仍是 30 秒。`global` 不设去重窗口：它的快照没有子进程成本，而跳过一跳会把「跨进程写入的频道状态」的最迟可见时间从 30 秒变成 60 秒。变更信号本身另有一层 75ms 的合并窗口（`lib/server/status-stream/coalesce.ts`，窗口可注入）：token 审计与频道写入常常成串到达，合并后一次重算而不是每写一次重算一次；兜底节拍不走这层窗口，仍是 30 秒。

**五、明确不动的轮询，写在这里免得后来人以为漏了。**

- **动作进行中的进度**：扫码登录（`lib/client/login-poll.ts`，2 秒）、录音音量（`lib/client/voice-recorder.ts`，100ms）、记忆整理（`lib/client/memory-panel.ts`，3 秒）。它们的生命周期与一次用户动作同长，页面闲置时本来就不跑，也不是「页面常驻的派生状态」。
- **配置值与能力探测**：项目设置里的记忆开关（`MemorySection`，5 秒）读的是一份配置，用来发现另一个窗口改了全局开关；沙箱能力探测（`useSandboxCapability`，60 秒）读的是本机装没装沙箱工具。两者都不是主题承载的东西，也没有变更信号；为它们加主题表条款的代价远大于一次低频读取。`hooks/usePolledJson` 因此只为这两个消费者留着。
- **时钟与动画**：`useNow`、`CronHumanizer`、`LoadingState`、`CronBuilder` 里的定时器驱动「现在几点」与转圈，不取数据。
- **会话事件流的重连退避**：`hooks/useAgentSession/transport.ts`、`lib/client/h5-session-source.ts` 的 `setTimeout` 是重连，不是轮询。

## Considered Options

- **给调度器任务列表、运行记录、子代理任务列表各加一个主题或字段。** 帧会带着任务定义与 runs 正文一起跑：`global` 帧在每轮消息结束时都会推（token 审计），把一张会变的表塞进它的载荷等于让每次推送都背上这份数据。改成「帧是信号、面板自己重读」，帧的形状与 ADR-0152 一致，也没有第二条真相处。
- **保留 `/api/status-bar` 的全部字段、只是不再定时调用。** git 摘要与会话用量是两条不同的读取路径，前者要起子进程。缩到推不到的三个字段之后，这个端点在无人订阅时不可能触发 git，验收第一条因此不再依赖「有没有人恰好调了这个端点」。
- **把 `global` 的 30 秒重读也搬进去重窗口。** 见上，会让跨进程频道状态的兜底从 30 秒掉到 60 秒，而这正是它唯一要覆盖的场景。
- **顺手把配置类轮询（记忆开关）也收编。** 越界：它不是派生状态，本次没有为它定主题，硬塞会给主题表加一条只为一份配置服务的条款。

## Consequences

- 调度器面板与运行记录的重读次数从「固定 2 秒 / 10 秒」变成「每收到一帧 `global`」：一轮对话里 token 审计会推帧，任务起止会推帧，另有 30 秒兜底。重读是一张小表的 SQLite 查询，成本与旧轮询同量级，换来的是任务起止立刻可见。
- 另一个窗口新建或修改任务，本窗口面板开着时的最迟可见时间变成一个兜底周期（30 秒），比原来的 2 / 10 秒慢；这条数据没有变更信号，收编时接受这个代价。
- 子代理任务列表在任何会话起止时重读一次，请求被打散到真实事件上，取代每 5 秒一次的空转。
- 状态栏没有 HTTP 兜底值了：git / today / channels 在推送不可用时是空的、并且按 ADR-0149 降权，而不是「5 秒前的旧值」。
- 已迁移数据的路径上不再有 `setInterval`，这一条由 `tests/unit/status-stream-no-polling.test.ts` 逐文件断言；「没人订阅就没有 git 子进程」仍由 `node scripts/verify-status-git-gate.mjs` 端到端验证。
- 被删的模块与状态：`lib/shared/scheduler-cadence.ts` 及其测试、`/api/sessions/running`、`/api/channels/[channelId]/activity`、`schedulerPanel` 的 `runsVisible` 与 `setSchedulerRunsVisible`。
