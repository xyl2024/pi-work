# ADR-0187: 模型请求重试落成 custom 条目，界面复用回合过程项重试行

> 修订说明（ADR-0179、ADR-0181）：模型请求重试与系统提示词批次、结构分隔线共用同一锚点顺序（结构分隔线 → 批次 → 重试 → 消息）；重试链聚合、失败 / 取消 / 等待 / 在飞状态判定与图标语义不变。

Date: 2026-12

## 状态

Accepted。

## 背景

pi 在模型调用失败时会自动重试（`auto_retry_start` / `auto_retry_end`），但这两条只是事件流，刷新即丢。失败的那条 assistant 消息（`stopReason:"error"`）虽然已由 SDK 写进 jsonl，中间失败却和最终失败一样渲染成红框错误消息，重试次数、退避时长、失败原因在会话文件里没有任何痕迹。dsh 把每次重试记成 durable 事件，并在回合过程组里渲染成一行可折叠的「模型请求重试」。

## 决定

- **持久化载体**：每次尝试在 `auto_retry_start` 时追加一条 `type:"custom"` + `customType:"model_retry"` 条目，data 为 `{version, attempt, maxAttempts, delayMs, errorMessage}`。不写 `role:"assistant"` 的真实 message entry：那会进 SDK 的上下文投影、用量统计与会话树。条目经 `sessionManager.appendCustomEntry` 落盘，随事件带出 `entryId` 供实时与回放去重。
- **中间失败不单独成行**：读取时，紧跟在一条 `model_retry` 条目之前的失败 assistant 消息（`stopReason:"error"`）不再进入消息列表；实时归约在 `auto_retry_start` 时把这条尾部错误消息移除并清掉流式错误态。只有后面没有重试条目的最终失败仍渲染成错误消息。旧会话没有 `model_retry` 条目，行为不变，不回填。
- **界面**：同一锚点（下一条可见消息之前）的连续重试条目聚合成一条链，渲染成回合过程项里的一行 `CollapsibleRow`，只显示最新一次 `(attempt/maxAttempts)`，随 `ProcessDetailsGroup` 折叠。标题按状态用「等待重试模型请求 / 正在重试模型请求 / 已重试模型请求 / 模型请求重试已取消」，折叠尾部 `· 2s` 倒计时，展开显示重试延迟与失败原因；图标 wifi / wifi-off，链后跟的是最终错误消息时用 wifi-off。进行中由 `delayMs` 本地推导等待与在飞两态，不另落 started 条目。没有 Trajectory 面板，所以不带 dsh 的 Inspect 按钮。
- **移除输入框上方的实时重试条**：进行中的重试直接在时间线里实时出现，落盘后以磁盘记录为准。
- **范围**：只做桌面聊天与持久化；h5、会话导出、个人助理拍平、会话树不动。`summarization_retry_*`（上下文压缩重试）不算模型请求重试。

## 考虑过的方案

- **写真正的 `role:"assistant"` message entry**：字面上更像「assistant 消息的一种」，但会污染模型上下文与用量，还得靠 `context_edit` 剔除。
- **只从已有失败 error 消息派生重试展示**：不用新增条目，但 attempt / maxAttempts / delayMs 无处存，回放不出来。
- **每次尝试写两条（scheduled + started）**：dsh 用 started 区分等待与在飞；Pi SDK 没有这个事件，状态由 `delayMs` 推导即可。

## 后果

- 每次模型请求重试让 jsonl 多一条小条目，重试密集时体积随次数线性增长。
- 会话文件里中间失败的 assistant 消息仍在（模型上下文投影里由 `context_edit` 剔除），只是 Pi Work 读侧不再展示它们。
- 重试行进入 `ProcessDetailsGroup` 的计数，随过程项一起折叠。
