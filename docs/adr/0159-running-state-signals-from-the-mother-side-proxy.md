# 运行位变化的信号由母进程代理就地发，宿主不需要再开一条帧

ADR-0150 把运行集合搬到 `session` 主题上，信号发在 `AgentSessionWrapper.updateRunningState` 与注册表的进出点。那条链路只在进程内模式成立：宿主模式下会话跑在 agent host 里，`notifyStatus("session")` 打在宿主的 `events` 模块上，而广播器在母进程（ADR-0095）。母进程这边只有一个代理：`createAgentHostRuntime` 收到 `event` 帧时把 `running` 赋值，`adoptHostedRuntime` 直接 `registry.set`，两处都不发信号。

`session` 主题又是唯一没有兜底轮询的：ADR-0153 的 fallback poll 挂在 `cwd` 数据源上，`session` 数据源的 `subscribe` 只有一个 `onStatusChange`。于是宿主模式下「活跃会话」只在页面重连时靠首帧快照对齐，回合开始与结束都不推。

**我们决定**在母进程这一侧补完：代理 `runtime` 在 `event` 帧让 `running` 翻转时 `notifyStatus("session")`；`adoptHostedRuntime` 在注册时、以及销毁回调里删除条目时各发一次（对应 ADR-0150 说的「集合的成员变了，`sessions` 与 `active` 都会变」）。

- **不新增协议帧。** 代理本来就是母进程关于宿主会话的唯一真相，`event` 帧已经带着 `state.isRunning`；再让宿主发一条 `session` 信号帧会多一份状态副本，还要在 `AgentHostGlobalStatusFrame` 的联合里扩一条分支。
- **只在翻转时发。** `frame.state` 每个事件帧都带，逐帧发等于把流式回合变成每 token 一次快照重取（`listAllSessionsHeaderOnly()` 加一轮广播）。代理自己比较前后值，跟进程内模式里 `updateRunningState` 的做法一致。
- **`compacting` 不参与。** `SessionStatus` 只有 `{sessions, active}`，压缩状态不在 `session` 主题里，翻转它没有订阅者。
- **宿主丢链与空闲退出走同一条路。** `markGone` 先把 `running` 置 false，再跑销毁回调；注册在 `adoptHostedRuntime` 里的回调删条目并发信号，所以「宿主没了」之后数字会归零，而不是停在最后一帧。

## Considered Options

- **宿主发一条 `global_status` 风格的 `session` 信号，母进程在 `applyGlobalStatusFrame` 里 `notifyStatus("session")`。** 语义上更贴 ADR-0148/0152 的「信号转发」，但代理收到的每一帧已经包含判断翻转所需的字段，转发方与被转发方对 `running` 的认知还得再对一次账。
- **给 `session` 数据源也挂一个兜底轮询。** 能治标，但每隔几秒重读一次会话索引，正是 ADR-0150 撤掉 `/api/sessions/running` 想省掉的那笔固定成本。

## Consequences

- 宿主模式下「活跃会话」数字、状态栏按钮、侧栏运行指示都随回合开始与结束即时更新。
- 信号数量与回合数线性相关，与事件帧数无关。
- 宿主内部自行打开的会话（子代理子会话走宿主里的 `startRpcSession`）在母进程没有代理，仍不进 `listRunningRpcSessions()`。打开子代理会话改由宿主认领之后这条不再成立，见 ADR-0160。
