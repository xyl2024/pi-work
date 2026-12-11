# 变更信号归服务端：cwd 主题只推摘要，文件级明细仍按需取

ADR-0147 把「agent 改动了文件」这个信号的消费者从浏览器搬到了母进程：会话事件里早就写好的失效判定（编辑类工具、含 `git` 的 bash 命令）现在由服务端读取，命中即在服务端重算 git 摘要并按 `cwd:<路径>` 主题推出去。本篇记的是落地时定下的三件事。

**一、判定只有一份，跟着事件走的是「谁在看」。** 判定落在 `lib/shared/git-invalidation.ts`：`worktreeMutationOf(toolName, args)` 回答一个调用会不会动工作树，`createWorktreeMutationWatch()` 把 `tool_execution_start` 记下的参数带到 `tool_execution_end`——因为结束事件本身不带参数，而 bash 要看命令里有没有 `git`。母进程的两个入口（进程内的 `rpc-manager` 事件发射处、agent 宿主模式下 `agent-host/runtime` 的 `onFrame`）都只调 `signalWorktreeMutations(sessionId, cwd, event)`，判定与会话内状态都在那一处，两个入口各自只有一行。

**二、浏览器的失效效果被删掉，不是被保留成空转。** `SessionEventEffect` 里的 `invalidate_git_status`、归约器里的产出、以及消费它的那个 case 一起删了。留着它而让处理函数什么都不做，等于留一个「看起来在管事」的分支；而浏览器确实不再需要这份判定——摘要由服务端推，推来就是新的。

**三、`cwd` 主题携带的是摘要，不是文件级明细。** `CwdStatus.git` 是 `GitWorkingSummary`（分支、改动文件数、增删行数），状态栏直接读它，所以摘要按主题共享一份、只算一次。Files 面板要的是另一份东西：每个文件的 status、暂存位、增删行。那份数据是每个标签页自己的视图数据，进推送流只会让帧随标签页数量膨胀。因此 `lib/client/git-status-store.ts` 保留 `startTracking(cwd, loader)` / `stopTracking()` 的对外形状与 `/api/git` 这条取数路径，只是**触发变了**：它订阅 `cwd:<path>` 主题，收到摘要变化时按需重取文件级明细。于是「每个标签页各自听会话事件、各自决定何时拉」变成「服务端说工作树变了，看的那个标签页才去取」。

**变更信号命中时强制取数，首帧也是。** `cwd` 数据源在变更信号到达后把下一次 `snapshot()` 标成 `force`，绕开 `getRepoStatus` 的 2 秒 TTL——否则一次编辑可能落进上一次状态栏读取留下的缓存窗口里，推送出去的是旧数。强制只发生在「有信号」和「首帧」两种情形，没有改 `git-diff.ts` 的缓存语义本身。

## Consequences

- 一次编辑或一次含 `git` 的 bash 结束，`cwd` 主题在一个事件传播内推出新摘要；浏览器不再为此发请求。
- 状态栏的 git 项来自 `useCwdStatus(cwd)`，与其它字段的 5 秒轮询解耦：前者实时，后者等各主题迁移完成（05 / 06 / 09）。
- 页面切换工作目录 → 订阅集合变化 → 重连 → 首帧是新目录的摘要，不需要任何额外补偿逻辑。
- `refreshGitStatus(cwd)` 保留给用户点「刷新」这种主动动作，它不是事件路径。
- 外部编辑器改动仍然只能等兜底轮询（ticket 04）；本片不引入 `fs.watch`。
- 没有 `EventSource` 的环境（jsdom、SSR）里 transport 开不出连接，状态停在 `connecting`，不会排定时器。
