# ADR-0194: 工具结束的结果先记在 settledToolResults，等 toolResult 消息落地

并行工具调用时，先结束的工具一直转圈圈到整批工具结束。根因在 pi 的 agent loop：并行分支（`executeToolCallsParallel`）在每个工具结束的瞬间就 emit `tool_execution_end`，但 `toolResult` 消息只在整批工具全部结束后才按调用顺序逐条 emit `message_start` / `message_end`。网页里的工具状态只有一条判据——`toolCallStatus(result)` 看 `result` 是否存在且非 partial，`result` 只来自 `messages` 里的 `toolResult` 消息与 `inFlightTools` 里的 partial 结果；`tool_execution_end` 一旦把条目从 `inFlightTools` 里摘掉，到 `message_end` 落地之间的那段窗口里没有 result，行就又画回了 running。

**一、把结果留在状态里，而不是在渲染层猜。** 归约器处理 `tool_execution_end` 时把结果转成一条非 partial 的 `ToolResultMessage`（含 `isError`、`details`、`durationMs`）放进新增的 `settledToolResults`，覆盖全部工具类型，不分 shell / subagent / codemode。渲染层与 `liveToolResultsOf` 只认结果，不认识「工具已经结束了」这件事；靠 `agentPhase` 之类的旁证推断工具结束，等于给每种工具再维护一份状态表。

**二、`inFlightTools` 只留正在跑的工具。** 结果号字段独立成 `settledToolResults`，`inFlightTools` 的语义与它在 `agentPhase` 里的角色都保持原样：正在运行的工具、partial 结果、`running_tools` 的列表。`liveToolResultsOf` 合并两者给显示用：partial 先铺，settled 覆盖同 id，`messages` 里的真值仍由调用方覆盖 `liveToolResultsOf` 的结果。

**三、清理时机跟着真值走。** `message_end` 的 `toolResult` 落进 `messages` 时删掉对应的 settled 条目（真值已经在那里），回合一关（`closeTurn`、`agent_start`）清掉所有剩余条目，避免异常路径把结果留到下一回合。`tool_execution_end` 的 `durationMs` 在协议类型里原本漏着（SDK 一直在发），补上后消息落地前也能显示耗时。

## Consequences

- 并行工具中先结束的行立即换成完成态（耗时、失败色一并到），与同批还在跑的行互不影响。
- 重连得到的快照仍从 `messages` 推导 pending，`settledToolResults` 不参与快照；重连后短暂回到 running 是「结果消息还没落地」的真实反映。
- `SessionEventMessage` 补了 `toolCallId` / `toolName`，`message_end` 的 `toolResult` 才能在归约器里按 id 回收 settled 条目。
