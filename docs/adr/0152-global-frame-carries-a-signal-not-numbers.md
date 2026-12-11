# 全局帧只带信号，token 数值仍以审计库为准

ADR-0148 定了「宿主链路承载全局帧」，本篇定的是这一帧长什么样、它在两侧各落在哪一行代码上。要让它从轮询变成推送，宿主进程必须在写 token 审计库之后说一声；问题在于「说一声」是说出数字，还是只说「库改了」。

**我们决定**帧里只带一个信号，不带数字：

```ts
{ type: "global_status", signal: "token_audit", at: number }
```

`signal` 是穷尽的枚举（`AGENT_HOST_GLOBAL_SIGNALS`），不是自由字符串——将来再有「子进程知道、母进程该知道」的事实，加的是枚举值，两侧的 switch 少写一处就是编译错误。帧不绑 `sessionId`，也没有请求 id：它不是请求，没有谁在等回执。

宿主侧写库与喊话相邻而不合并：`recordCall` 成功之后，`message_end` 钩子调同一条路；失败的分支不喊话，因为库没变。母进程收到帧后只做一件事——`notifyStatus("global")`，`global` 主题的数据源重新 `summarize("today","none").totals` 取一份新快照。数字永远来自库这唯一的真相处，帧只负责说「该重读了」。这样宿主进程的账与母进程的账不可能各算一份。

同一个呐喊函数在两种进程里落点不同：在 agent 宿主里走链路回推帧，不在宿主里（母进程自己也可能写这张表）直接 `notifyStatus("global")`。判定复用既有的 `isInsideAgentHost()`，不新造环境探测。

**分发处一律穷尽。** 宿主侧的 `main.ts`、母进程侧的 `supervisor.ts` 与 `runtime.ts`、动作处理器 `mother-actions.ts`，都改成对 `frame.type` 的 switch，把每种帧显式列出，并以 `const exhaustive: never = frame` 收口；没有 `default`、没有 `if (type !== "x") return`。多一种帧时，漏改任何一处都是编译错误，而不是静默丢弃（ADR-0148 的「两侧显式处理未知帧」靠 `decodeAgentHostFrame` 的 `unknown_type` 兜底，不靠分发处的默认分支）。

## Consequences

- 全局帧不落盘、不重放。母进程重启或宿主进程重启后，订阅者靠 `global` 主题的首帧快照对齐；重启期间发生的变化不会补发，也不需要补发——它们已经在库里。
- 一帧最多换来一次 `summarize` 查询，与刷新状态栏的那一次同价；广播器的「同一轮合并成一次快照、一帧」让连发的多帧不会连查多次。
- 客户端状态栏的 today 项直接读 `useGlobalStatus().today`；`/api/status-bar` 的 `today` 字段已随轮询一起删掉（ADR-0157），端点只剩推不到的 `os` / `shell` / 当前会话用量，挂载取一次，不再有 HTTP 轮询兼作兜底。

## 例外

信号带载荷的那一种（后台作业）见 ADR-0155：它的真相处只在子进程内存里，母进程没有库可重读，所以帧必须把裁剪后的快照一起带过来。
