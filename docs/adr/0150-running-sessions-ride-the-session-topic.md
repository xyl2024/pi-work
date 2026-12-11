# 会话运行状态随状态事件推送，会话索引只在运行集合变化时读一次

运行中会话列表原来由 `hooks/runningSessionsStore.ts` 每 3 秒打一次 `/api/sessions/running`，服务端每次都要走一遍 `listRunningRpcSessions()` + `listAllSessionsHeaderOnly()`。运行位本身早已是事件驱动的（会话事件流里带着 `agent_start` / `agent_settled`），所以这里的轮询换来的唯一东西是「最多滞后 3 秒的标题与 cwd」，代价却是把所有标签页、所有时刻的会话索引读取都乘上了一个固定频率。

**我们决定**把这份状态整体搬到 `session` 主题上：数据源是 `runningSessionsPayload(listRunningRpcSessions(), await listAllSessionsHeaderOnly())`，变更信号只在**运行集合真的变了**时才发。

- **信号发在运行位迁移点，不发在定时器上。** `AgentSessionWrapper.updateRunningState` 在 `agent_start` / `agent_settled` 前后各算一次 `isRunning()`，只有前后不同才 `notifyStatus("session")`；手动压缩让 `compactInFlight` 翻转时同理。注册表进出（`registerSessionRuntime` / `unregisterSessionRuntime`）各发一次——集合的成员变了，`sessions` 与 `active` 都会变。
- **会话索引的读取被绑在信号上。** 广播器收到信号才重取一次快照，`listAllSessionsHeaderOnly()` 自身带索引缓存（`lib/server/sessions/index-store.ts`），所以一轮对话的开头与结尾各读一次缓存命中，不再是每秒一次的固定成本。不发周期性刷新。
- **客户端不再自己维护轮询状态机。** `useRunningSessions()` 变成 `session` 主题快照的派生：`runningSessionsSnapshot(payload)` 把 `{sessions, active}` 摊平成 `{byId, count, active}`，对外形状与轮询版一致，`AppShell` 与 `SessionSidebar` 不动。页面隐藏期间 store 关连接，切回时首帧快照整份覆盖，错过的增减一次补齐；这条能力在骨架里（ADR-0147 / 0149），本片只是消费它。
- **`/api/sessions/running` 保留但不再被调用。** 它的去留与其余快照端点一起在收尾片处理；在那之前它只是没人调的代码，不会再产生定时成本。

## Consequences

- 运行位之外的东西不再自动追上：会话在**运行期间被改名**时，`active` 里的标题会停在回合开始那一刻取到的值，直到下一次运行集合变化或重连。接受——列表的存在意义是「现在哪几个在跑」，标题的即时性属于会话列表页面的职责，那里有自己的事件流。
- 运行位的判定仍以本进程的 `listRunningRpcSessions()` 为准，与迁移前的端点同源；宿主进程模式下的补齐不在本片范围。
- 会话索引的其它消费者（会话列表页、token 审计）不受影响，它们各自读取，本片没有把索引改成共享缓存。
