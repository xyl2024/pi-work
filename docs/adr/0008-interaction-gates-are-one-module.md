# 交互闸门是一个 module：一张表、两类闸门、不变量靠结构而不靠断言

服务端有两件事需要「一次工具调用停下来等用户」，它们的骨架被写了两遍：`AgentSessionWrapper` 的 `pendingPermissions`（`lib/server/rpc-manager.ts:113-114`、`:491-546`）与 `pendingUserInputs`（`:115`、`:561-650`）。两处都维护同一件事——按 `toolCallId` 存一个未兑现的 Promise、广播一条合成的 SSE 事件、等客户端 POST 回来 resolve、超时或销毁时收摊——两处也都写着同一段「重复请求返回既有 promise」的包装（`:492-499` 与 `:565-572`）。代码里曾留有一条为这份重复辩护的注释（`lib/server/rpc-manager.ts`，已按项目约定随注释清理移除）：*「Distinct from `pendingPermissions` because the data shape, lifecycle, and front-end renderer are entirely different.」* 拆开看只有 data shape 站得住：front-end renderer 在客户端，不该成为服务端代码重复的理由；lifecycle 恰恰是同一个（挂起 → 决议 → 收摊），差异只在策略。

重复已经产生三处漂移，且都不是口味问题：

1. **刷新页面时提问会重播，权限确认不会。** 服务端只有 `snapshotPendingUserInputs()`（`:640`），`app/api/agent/[id]/events/route.ts:64-81` 也只重播提问。于是刷新后那个危险命令的确认在界面上再也看不到，而服务端的 Promise 仍在等 `dangerous_patterns.timeout_ms`（默认 5 分钟）把它自动拒绝——agent 收到一个用户从未做出的「拒绝」。
2. **提问没有截止时间。** 权限确认 5 分钟自动 deny；提问没有任何计时器，而回合进行中 idle 回收会被顶掉（`resetIdleTimer` 的 `if (this.isRunning()) return;`，`:453-471`），所以一个没人回答的提问可以让一个回合永远挂着。
3. **「本会话总是允许」是一份裸 `Set<string>`。** `allowedThisSession` 同时收 `codegraph_init` / `codegraph_index` 与用户可配的危险规则名（写点只有 `:540`，读点 `:1326` 与 `:1358`），中间没有前缀也没有类型隔离。

**我们决定**，这条关注点是一个 module（`lib/server/interaction-gates.ts`，按会话一个实例、由 wrapper 持有）：它拥有挂起表（开一张、决议、快照、全部作废）、**调用点的闸门序列**（按会话档位自动拒绝 → 查本会话备忘 → 提问 → 解释决定）、重播契约（`snapshot(): SessionEvent[]`，两种闸门都返回线协议事件）与会话级备忘。两个闸门是它的两个 adapter，各自保留类型化的对外名字与线协议不变。

三条边界：

- **表对载荷泛型，不变量不做断言。** 「同一会话至多一个闸门」今天成立，靠的是 pi「先串行 preflight、再并行执行」加上 `ask_user_questions` 声明的 `executionMode: "sequential"`（整批因此降级为串行），而权限确认恰好是在 preflight 阶段提的；这是借来的地基。module 用一张表在结构上让「装不下两个」成立（这条借来的假设只记录在本文，代码里不写注释），但**不**为了它抛错——SDK 哪天改了行为，我们要的是降级，不是线上崩溃。
- **module 产出「决定 + 一句拒绝理由」，不产出 pi 的形状。** ADR-0001 要求对子代理说一句话（今天那句在 `subagentPermissionBlock`，`:1064`），所以理由文本是 module 的活；但 `{ block: true, reason }` 是 pi 的扩展返回值形状，由调用点包。这样 module 的测试不需要 SDK 的类型（ADR-0003 规则 3）。
- **配置不进 module。** 超时以 `timeoutMs: number | null` 传入（`null` 即没有截止时间）；`dangerous_patterns.timeout_ms` 原地不动（它属于那组规则），提问的截止时间另开一个键。module 不认识配置文件。

## Considered options

- **只抽挂起表，闸门序列留在两处。** 省下的只是骨架（每份约 30 行），而 `:1326` 与 `:1358` 那份「查备忘 → 按档位拒绝 → 提问 → 解释决定」仍是第三份复制，任何单点 bug 修复都不会消掉它；ADR-0001 的规则也继续散在两个 `if` 里，只靠 `tests/unit/subagent-profiles.test.ts` 兜着。
- **连客户端的两个队列一起收。** 客户端的两个面是**刻意**不同的交互：权限确认是抢焦点的全屏模态（`PermissionDialog`，portal 到 body），提问是可以滚过去的内联卡片加侧栏小圆点（`AskUserQuestionsPanel` 与按 `sessionId` 分桶的 `askUserQuestionsStore`）。合并它们是在改产品，不是在深化 module。
- **两个类型化闸门各持一张表，只共享一个私有原语。** 读起来各自独立，但「至多一个」这条不变量又回到运气上，且第三种闸门出现时要再抄一次。
- **不建 module，只把三条漂移各自修掉。** 最省，但留下第三份复制与两处 ADR-0001 判定；三次独立修复也仍然要各自摸一遍这两份骨架。

## Consequences

- 这一刀**不是**行为冻结的搬移：它顺手修掉漂移 1（权限确认也会在重连时重播），因此 PR 必须显式列出这条行为变更，而不是声称「什么都没变」。漂移 2（提问的截止时间）与漂移 3（备忘命名空间）各自另开一刀：前者改 agent 的行为，后者改配置语义。
- ADR-0001 的「子代理默认快速拒绝」与 ADR-0025 的无人值守档位从此有一个代码归属地；`ask_user_questions` 那条仍然靠工具集白名单排除（`lib/server/subagent-tool.ts` 的 profile 常量），是另一套机制，本 ADR 不合并它们。
- 重播只有一条路径：route 调 `snapshot()` 并把返回的事件 encode 一遍。客户端侧无需新逻辑——提问靠 reducer 的 `seenAskUserQuestionsToolCallIds.claim` 幂等，权限靠 `hooks/usePendingPermissions.tsx:33-38` 按 `toolCallId` 去重，且 reducer 对 `permission_request` 不写状态（`lib/shared/session-events.ts:642-653`）。
- 探查中发现的一条**未修**缺陷：`resolvePermission` 不校验决定载荷（`dispatch` 里是 `command.decision as PermissionDecision`，`:909`），而调用点只把 `"deny"` 当作拒绝（`:1363`）——一个未知字符串因此等价于**放行**。闸门的默认值不该是放行；本 ADR 只记录它，修它另开一刀。**已修（2026-12，ADR-0107）：词表换成闭集，载荷必须校验，未知值一律结算为 `unavailable` 即拒绝，`allow_similar` 与会话备忘连同 `clearSessionMemo` 一并删除。**
- 「同一会话至多一个闸门」没有任何代码在守。以后 pi 若并行执行 `ask_user_questions`，两个闸门会同时挂在客户端的两个面上——这是本 ADR 明确接受的风险。

## 修订 2026-09-18（交付拆分：#67 / #68 / #69）

上文描述的是这条决定的**终局形状**，它的交付拆成三票，每票自带 PR 与检查清单：

- **#67**：`permission` 那一半——module、挂起表、会话级备忘，以及两处调用点的闸门序列。它**没有可见行为变更**，因此不携带下面那条漂移 1 的行为变更。
- **#68**：把提问的闸门搬进同一张表（表因此对载荷泛型化）。
- **#69**：重播收成一条路径——`snapshot()` 与 SSE 路由接线；「顺手修掉漂移 1」的可见行为变更（刷新后挂着的权限确认会重新出现）随这一票交付，并由那一票的 PR 显式列出，而不是声称「什么都没变」。

## 修订 2026-12（agent 运行时移出 Next 进程）

闸门 module 的边界没变（一张表、两类闸门、`snapshot()` 是唯一的重播路径），但它的**挂起表现在住在宿主进程里**：

- 表、序列、备忘都在宿主里跑（那是唯一有活会话的地方）。母进程侧的 `SessionRuntime.gates` 只是「发命令 + 本地镜像」：`clearSessionMemo()` / `invalidatePermissions()` 变成 `{ kind: "gates", action }` 命令，宿主执行完把当前挂起闸门回给母进程。
- 重播要**过边界**，但仍然不同步 RPC：`snapshotPendingGates()` 返回跨进程实现按事件帧维护的本地镜像（滚动更新，随每条事件帧带上 `pendingGates`）。刷新页面时的重播因此仍是「route 调 `snapshot()` 再 encode 一遍」，语义没变：挂着的两类闸门都会重新出现。
- `snapshot()` 的返回形状（线协议事件）与幂等要求不变；客户端侧不需要新逻辑。
- 一条新的已知紧张关系：挂起闸门会让宿主不进入空闲退出（ADR-0096 的 `pending_gates` 活跃源），所以「用户关掉标签页但没回答提问」会让宿主留到闸门超时（默认 5 分钟）为止。这是刻意接受的：问题的截止时间本来就是产品语义，进程不该比它更早消失。

## 修订 2026-12（闸门只剩权限确认）

上文「一张表、两类闸门」的**两类**已被推翻，其余部分仍然成立（一张表、调用点的闸门序列、`snapshot()` 是唯一的重播路径、会话级备忘）。

- 提问不再是闸门的一种形态：它不再进入挂起表，也没有结算方法与快照事件。它在 `execute` 里挂出问题就返回，并把这一批工具结果标记为终点，回合因此结束；答案稍后以一条普通用户消息回到会话。理由与代价见 ADR-0100。
- 因此本 ADR 里以提问为前提的那些判断一并失效：「同一会话至多一个闸门」不再需要借提问声明的串行执行来当地基（那条借用只剩 preflight 阶段提权限确认这一段）；「以后 pi 并行执行 `ask_user_questions` 时两个闸门会同时挂在客户端的两个面上」这条风险不再存在；超时策略也不必再分两种闸门（`timeoutMs: null` 那种用法没了）。
- 上一条修订里的紧张关系也跟着消失：提问不再计数进 `pending_gates`，宿主不会因为一批没人回答的问题而留到超时（ADR-0096、ADR-0100）。剩下的紧张关系只属于权限确认：它仍然会把宿主留到自动拒绝为止。
- 闸门 module 的代码因此瘦回去了：`UserInputGateRequest`、`requestUserInput`、`resolveUserInput`、`GateKind` 与 `PendingGate.kind` 全部删除，挂起表只剩一种载荷，`snapshot()` 只可能产出权限事件。
- 本文其余叙述保留原样：它描述的是当时的两类形态与当时的取舍，不是今天的形状。
