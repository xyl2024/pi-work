# ADR-0103: 插话先停掉当前回合，再把话发出去

Date: 2026-12

## 状态

Accepted。

## 背景

pi SDK 的 `steer()` 只是把消息塞进 steering 队列，等当前回合那一批工具调用全部执行完（`agent-loop` 在工具批次结束后才 `getSteeringMessages()`）才交给模型。工具跑得久——构建、长命令、等子代理——插话就跟着等；模型正在写长思考或长回答时也一样，插话得等它自己停下来。

用户要的语义其实是「先手动停止，再发出去」合并成一个动作：插话即改变方向，眼前这一步不该再跑完。

## 决策

- **回合在跑时，插话 = 停止当前回合 + 把插话作为新回合的输入**：`rpc-manager` 的 `steer` 命令先看 `inner.isStreaming`，为真就 `abort()` 等本回合落定，再把插话文案作为新 prompt 发出。没有回合在跑时仍走 `steer()` 排队，保留「先攒着、下一条输入时一起送」的旧语义。
- **判据是整个回合，而不是「有没有工具在跑」**：流式输出、工具执行、等权限都算一个回合，插话一律停掉。SDK 没有「只断工具批次、保住本回合」的入口——abort 信号是整个 run 共用的，abort 之后那次模型请求也用同一个已 abort 的信号，必定以 `aborted` 收尾——所以切断只能走「结束本回合」。
- **停止前先否掉挂着的权限门**：`beforeToolCall` 里的危险命令权限门不响应 abort 信号，不先 settle 的话 `abort()` 会一直等，插话永远发不出去。因此 `InteractionGates.denyPending()` 把这些门按 `deny` 结掉，工具结果记为「被拒绝」。
- **插话停的是回合，不是子代理任务**：子代理任务的生命周期只由显式停止决定（停止按钮、删会话、停止全部子代理、host 关闭），工具等待被中断只结束观察。`stopTurnForSteer` 在 `abort()` 前后用 `beginSteerAbort(sessionId)` 标住这条会话，`subagent-tool` 把工具的 abort 信号交给 `manager.wait` 时带上 `isStopRequest: () => !isSteerAbort(parentSessionId)`：标记在身时 abort 只结束观察，子代理照旧跑，结果文案就是「等待被取消，任务仍在跑，用 `wait` 继续观察」。判定在 abort 派发那一刻同步求值，不赌 `abort()` 什么时候返回。
- **用户看不到第二份插话文案**：新回合的 user 消息在客户端按 `message_end` 的合并规则落回那条 `[steer]` 预览上，对话里不出现重复气泡。

## Considered options

- **只 `agent.abort()` 然后靠 SDK 自动续跑**：abort 后的 steering 消息会被下一轮请求带着走，但那次请求用的是已 abort 的信号，结局是回合直接结束、插话留在对话里没人回答。
- **只在工具执行时切断，流式输出照旧等（上一版实现）**：模型写长思考时插话仍然要干等，而「等它写完这几百字」对用户没有价值。
- **在下一批工具调用前 block 掉工具、保住回合**：比 abort 温和，但只覆盖工具，覆盖不了流式输出，得与 abort 两条路并存。
- **自己造一个「只 abort 工具批次」的钩子**：得改 pi-agent-core 的 run 生命周期，超出 pi-work 能维护的范围。

## Consequences

- 被停掉的回合在历史里留下一条 `aborted` 的 assistant 消息（可能带半截正文或思考）；它转成 LLM 请求时被 SDK 跳过，只影响回放。工具批次里没开始执行的调用不再执行，跑到一半的以 `Operation aborted` 收尾。
- 子代理工具等待中被插话停掉时，子代理继续跑（等待结果记为「未被取消」）；按停止按钮或停止全部子代理时，子代理仍按 `stopOnAbort` 语义取消。后台任务两种情况下都照旧存活。
- 非交互入口（Open API、微信、H5）走同一条 `steer` 命令，行为一致。
