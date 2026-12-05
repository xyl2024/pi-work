# ADR-0098: 会话空闲销毁归宿主，母进程侧的代理在会话丢失时自愈

Date: 2026-12

## 状态

Accepted（实现：`lib/server/session-idle-ownership.ts`、`lib/server/agent-host/main.ts`、`lib/server/rpc-manager.ts`、`lib/server/agent-host/runtime.ts`）。

## 背景

`AgentSessionWrapper` 一直带着自己的空闲销毁：启动时挂一个 10 分钟定时器，每次会话事件重置，到点 `destroy()`。单进程时代它是对的——那是唯一一处能回收会话运行时内存的地方。

拆出宿主之后，同一件事有了第二个负责人：宿主按六项活跃来源判定空闲，自己退出整个进程（ADR-0096）。两个负责人都按时履约的结果是：

1. wrapper 的 10 分钟定时器先到，宿主内那条会话被销毁；
2. 宿主通过 `runtime.onDestroy` 把 entry 从会话表里删掉，**静默**——它不欠母进程任何通知，`close_session` 也不是它发的；
3. 母进程手里只有一个代理（`createAgentHostRuntime`），它的 `isAlive` 只在**宿主链路关闭**时翻假，于是它继续报告「活着」；
4. 之后每条命令打到宿主都是 `unknown_session`，而所有入口都优先复用这条僵尸代理（`getRpcSession(id)?.isAlive()`），于是永远不重建。

结果是「这个会话再也打不开」，直到服务重启。线上 01a24195-06db-7336-9e62-c45bbca46c34 就是这样卡的：会话文件完好（252 条 entry，SDK 能打开）、历史能读，但 `includeState` 与任何 `send` 都 500 `No such session`，日志里同一个运行时前缀一直重复到重启。

## 决策

- **空闲销毁只有一个负责人：跑在哪个进程里，就由哪个进程判。** 宿主进程（`lib/server/agent-host/main.ts`）在入口声明 `delegateSessionIdleToHost()`，wrapper 从此不挂空闲定时器；进程内模式（`PI_WORK_AGENT_IN_PROCESS=1`）不声明，wrapper 照旧 10 分钟自毁。判定读一处：`sessionIdleDestroyMs()`。
- **母进程不信任自己的镜像，收到 `unknown_session` 就收摊。** `AgentHostRuntime` 的响应分支见到这个错误码就 `markGone()`：`isAlive` 翻假、挂起的请求全部失败、`destroy` 回调跑完（`adoptHostedRuntime` 顺手把它从会话注册表删掉）。下一次打开会话时注册表是空的，自然重新拉起宿主并重建。自愈不是重试——这一条请求**照旧失败**，但失配不再永久。
- **不在宿主里给「会话被销毁」加一条通知。** 会话事件协议不为此新增类型（ADR-0007 与 spec §五 的约束），而 `unknown_session` 本来就是宿主已经能给出的、带明确错误码的回答：母进程据此推断「它不再持有这个会话」即可，不需要第二条通道。

## Considered options

- **保留 wrapper 的定时器，改成「销毁前先通知母进程」。** 要新增一条跨进程通知，母进程还得在收到后区分「宿主主动关的」与「宿主没了」，两者后果一样，多一条协议只为让两种收摊方式长得不同。
- **保留 wrapper 的定时器，宿主侧不删 entry。** 那 entry 里躺着一个死的 runtime，后续 `send` 会因为 `!runtime.isAlive()` 报同一个错，只是把静默失效往后挪一层。
- **母进程收到 `unknown_session` 时立刻重建并重放这条命令。** 看上去更贴心，但「重放」对 `send` 族命令不安全（`prompt` 会被执行两次的风险落到协议层就晚了），而且真正的成因（两个空闲负责人）没被修掉时会变成每次请求都重建一次的抖动。
- **只在母进程加自愈，不动 wrapper。** 会话会每 10 分钟被销毁一次再重建一次，缓存全冷、上下文重新加载，用户每次回来都要等；成因还在。

## Consequences

- 宿主内的会话只随宿主进程的生死而生灭；「打开过的会话在宿主里一直活着」成为可依赖的前提（ADR-0095 的 `isAlive`/`isRunning` 本地镜像因此更可信）。
- 进程内模式的行为不变：没有宿主替你管空闲，wrapper 的 10 分钟自毁仍然是唯一回收点，`tests/unit/wrapper-idle-destroy.test.ts` 两条都守着。
- 母进程与宿主失配（宿主崩溃恢复、被人手工 kill、或者将来新增的任何「宿主自己丢掉会话」的路径）从此有统一的收场方式，而不是各自卡死；代价是这类请求会失败一次。
- 这条不掩盖宿主链路整体的失联：链路关闭仍走既有的「运行时丢了」路径（ADR-0095 / spec §五），`unknown_session` 只覆盖「链路在、会话不在」。
