# 后台作业的全局帧带载荷，因为它的真相处只在进程内存里

后台作业（`bash` 交出的后台命令）的状态存在跑这条命令的那个进程里：宿主模式下是 agent 宿主子进程的进程内 Map 加一份临时输出文件，母进程只能靠既有的 `query` 命令要一份快照。客户端曾经靠 2 秒（浮窗打开时）/ 5 秒（空闲时）轮询 `/api/sessions/<id>/background-jobs` 来知道作业起了、变了、结束了。

**我们决定**让它复用 ADR-0148 的全局帧：`global_status` 增加一个信号值 `background_jobs`，帧里带上按会话归组的作业视图。

```ts
{
  type: "global_status",
  signal: "background_jobs",
  at: number,
  backgroundJobs: { sessionId: string; cwd: string; jobs: BackgroundJobView[] },
}
```

这一帧**带载荷**，与 ADR-0152 的「只带信号」不同，理由是 ADR-0152 的前提在作业这里不成立：token 数值有一个母进程也读得到的库当真相处，帧只需要说「该重读了」；作业没有库，真相处就是子进程的内存，说「该重读了」之后母进程只能再发一次 query，等于把同一份数据多走一趟链路。载荷归组、裁剪后直接就是客户端要的东西。

职责落点：

- 跑 bash 的进程在作业开始、状态变更（取消）、结束时各回推一帧：`lib/server/background-shell-jobs.ts` 的 `onChange` 交给 `announceBackgroundJobs`，在宿主进程里走链路回推，否则（母进程自己持作业）直接应用。判定仍复用 `isInsideAgentHost()`，不新造环境探测。
- 母进程收到帧后存进内存镜像（sessionId → 快照），并对 `cwd:<cwd>` 主题 `notifyStatus`；`CwdStatus` 因此多一个 `jobs` 字段，按 sessionId 归组，客户端只取当前会话那一份。
- 两条路径（宿主回推、母进程本地）都经过同一个 `applyBackgroundJobsSnapshot`，所以同一个订阅者拿到的帧形状只有一种。
- 载荷沿用既有的读取上限：每个会话最多 `BACKGROUND_JOB_VIEW_LIMIT = 20` 条（HTTP 那份列表同样按这个上限截），每条只带 `BACKGROUND_JOB_OUTPUT_TAIL_BYTES`（16KB）的输出尾部，完整输出永远不进程间搬运。
- 帧不落盘、不重放（ADR-0148）；镜像在宿主进程消失时清空（作业随进程一起没了）。母进程重启或刷新页面靠 `cwd` 主题的首帧快照对齐，所以浮窗打开即有值。

## Consequences

- 运行中的作业输出不会逐块推送：只有状态变化才产生帧，浮窗里看到的尾部是最近一次变化时刻的内容。要更密的刷新得另加「输出增量」的节流信号，不在本篇范围。
- 镜像是一份拷贝，不是真相处。宿主进程死掉后它必须被清空，否则浮窗会展示已经不存在（输出文件也没了）的作业。
- 帧最大约「每会话 20 条 × 16KB」，比 token 那种空帧大得多；因此只在状态变化时发，不发心跳式的刷新。
- 客户端不再为后台作业轮询：`BackgroundJobsButton` 读 `cwd` 主题，`/api/sessions/<id>/background-jobs` 保留为接口但不被浮窗使用。
