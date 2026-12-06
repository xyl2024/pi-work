# ADR-0111: 建议问题属于对话内容的末端，而不是树的末端条目

Date: 2026-12

## 状态

Accepted。修订 ADR-0027 第 2 条里「leafId 就是活动路径的末端 entry id」这一句，存储格式与触发点不变。

## 背景

建议问题按 `(sessionId, leafId)` 落盘与读取，`leafId` 原本取活动路径的**末端 entry id**。但会话树里不只有消息：切换模型追加 `model_change`、切换思考强度追加 `thinking_level_change`、会话改名追加 `session_info`，它们都推进 leaf，都不改变下一次对话要发给模型的上下文。

于是「换模型/换思考强度」被当成了「换了分支」：客户端当前的 leaf 变成那条 `model_change` 的 id，与服务端已存的建议 key 对不上，占位提示当场消失，并触发一次对相同上下文的重算（用户看到的是「推荐问题没了」，账单上多一次调用）。同理，客户端把「这一轮开始了」的抑制记在 leaf 上，也会被同样的写入误伤。

## 决策

**建议问题的归属叶子（anchor）取活动路径上最后一条承载对话的 entry**：`type` 为 `message`、`custom_message`、`branch_summary` 的那一条。`model_change`、`thinking_level_change`、`usage`、`label`、`session_info`、`compaction` 都不算。

三处共用这一条规则：

- 服务端 `resolveSuggestionLeafId(path)`（`lib/shared/suggested-prompt.ts`）决定落盘与命中的 key，`suggestForSession` 与 `resolveSessionLeafId` 都改用它。
- 客户端 `selectSuggestionLeafId(contextEntryIds)`（`lib/client/suggested-prompt-state.ts`）取「当前上下文最后一条消息的 entry id」，服务端的 `path` 与客户端的 `entryIds` 都是同一套投影（`buildSessionContext` 只把 `message` / `custom_message` / `branch_summary` 放进 `entryIds`，`compaction` 被跳过），因此两侧算出的 id 一致。
- 客户端把 anchor 而不是 `activeLeafId` 交给 `useSuggestedPrompt`：换模型、换思考强度、改名不再动它，建议既不消失也不重算。

`compaction` 有意不算 anchor：压缩后叶端就是压缩条目，anchor 停在被保留的最后一条消息上，压缩前的建议继续有效，压缩也不会触发重算。

## 取舍

- 客户端与服务端各算一遍 anchor，靠「`entryIds` 与路径投影一致」这条不变量对齐，没有共享的运行时值。共享它需要把 `entryIds` 的来源塞进建议接口，代价比这行代码大。
- 「同一 anchor 的上下文必然相同」这条前提比原来弱一点：anchor 之上的 `model_change` 会改变后续生成用的模型，但不改变对话内容，所以建议仍然复用——这正是本 ADR 想要的行为。
- 升级前的 sidecar（key 为当时的末端 entry id）仍可命中：那时没有 trailing 非对话条目时 anchor 与原 key 相同；对不上的历史会话按 ADR-0027 的既有取舍当作「打开时补算」。

## 后果

- 切换模型或思考强度不再触发建议重算，也不会再丢掉已显示的建议。
- 会话改名（`session_info`）同理不再破坏建议。
- 若以后有新的事件类 entry 参与 leaf 推进但不承载对话，只要不加进 `CONVERSATION_ENTRY_TYPES`，建议就自动不受影响。
