# ADR-0131: 整理节奏是三态设置，排期每次从配置重算

Date: 2026-12

## 状态

Accepted。

它细化 ADR-0125 的「触发」：整理可以由界面手动发起、按 cron 自动发起，或者干脆关掉。

## 背景

`memory.enabled` 只管「注入不注入」。整理要不要自己跑、多久跑一次，在此之前没有地方说。用户想要的是「先手动观察一阵，再交给它自己跑」，所以要三个状态而不是一个开关：关闭 / 只手动 / 定时。

调度有两处现成的形态可借：用户定时任务（`scheduled_tasks` + `next_run_at` 落库 + `reconcileStaleTasks` 只推进不补跑），以及 croner 本身（`nextRun(from)` 永远给未来时间点）。整理只有一个任务，不需要表、不需要 per-task 时区、不需要运行历史双份（历史已经在 `memory_dream_runs`）。

## 决策

**设置项长在 `memory` 里：`rhythm`（`off` / `manual` / `scheduled`）与 `cron`。** 默认 `manual` + 每周一次的 `0 4 * * 0`：打开记忆不会顺带打开一个花钱的后台会话。`rhythm` 与 `cron` 都过设置链路（`config-types.ts` → `config.ts` → `settings-keys.ts` → `/api/settings` → `use-settings-write.ts`），保存即时生效，和开关类设置同一套语义。

**下次运行时间不落盘，每次从配置与「现在」重算。** `nextMemoryDreamAt({enabled, rhythm, cron}, now, timezone)` 是唯一的排期计算点，纯函数，croner 的 `nextRun(now)` 保证结果严格在未来。没有 `next_run_at` 列就没有「错过了一堆积压触发点」这回事：进程睡了一周再醒来，算出来的仍是下一个未来时间点，只推进、不补跑，也不需要 `reconcileStaleTasks` 那样的对账。重新开启同理——不存在可回放的历史。

**进程内只有一个 `setTimeout`，`unref` 掉。** `createMemoryDreamScheduler` 持一个定时器：到点先算并武装下一个点，再调 `startDream()`，于是「跑得久」不会滑成连发。延迟超过 `2^31-1` 毫秒时先武装到上限，醒来发现还没到点就续上。设置保存后调 `reschedule()` 重算，关掉就清定时器。

**关掉是真关掉，两处都关。** `rhythm: "off"` 时既不排期，`POST /api/memory/dreams/run` 也拒绝（界面同时收起「现在整理」按钮）；`memory.enabled` 为 false 时上游先拒。整理历史仍然可读。

**手动与定时走同一个入口：`getMemoryDreamManager().start()`。** 定时路径不复制一份启动逻辑，因此产物、锁、上限、会话载体、**模型来源**完全一致——模型继承设置里的默认模型，不降级；本迭代不给整理单独的模型设置。

**时区取服务端本地时区。** 整理不是用户约定的提醒，跨机器搬配置时按本机时间跑比按某个固定时区跑更符合预期；用户定时任务那套「浏览器时区」的复杂度不值得搬过来。

## 考虑过的方案

- **复用 `scheduled_tasks` 建一条隐藏任务。** 用户会在任务列表里看见它，关掉记忆后还得清理；整理的历史与锁本来就自成一套，共用表只带来耦合。
- **把 `next_run_at` 落库，靠对账推进。** 库里的时间点比磁盘上的 cron 更容易漂，而这里只有一个任务、一次纯计算就够。
- **节奏用两个布尔（自动 / 手动）。** 三态是互斥的，「关闭」与「只手动」用布尔表达会出现非法组合。

## 后果

- 排期只有一处真源：配置。想改节奏就改配置，进程内的定时器跟着重排。
- 进程重启不做补偿：停机期间该跑的整理不补跑，下次按未来时间点触发。这与用户定时任务 `reconcileStaleTasks` 的「只推进不补跑」一致。
- `memory.enabled` 与 `rhythm` 的组合判定集中在 `nextMemoryDreamAt` 与两个路由里，别处不再判。
- 参见 ADR-0125（整理是后台无人值守会话）、ADR-0129（计划与落盘）、ADR-0130（回放评测）。
