# ADR-0102: 模型调用失败只在「已经定局」时报出来

Date: 2026-12

## 状态

Accepted。

## 背景

一次回合里模型调用失败是很常见的中间态：限流、网关抽风、流断掉。pi SDK 自己会重试（`auto_retry_start` / `auto_retry_end`），重试成功后这次回合照常往下跑，模型照样给出回答。

旧行为把每一次失败的模型调用都当成回合的失败来记账：`message_end` 把错误写进 `pendingAssistantError`，`agent_end` 见到它就写 `runtimeError` 并弹 toast。而这条草稿只有「有错误才写」的写者——重试成功后那条成功的 `message_end` 不会把它抹掉。于是错误一路留到回合真正结束，等 `agent_end` / `agent_settled` 到达时，用户被告知「模型调用失败」，标签页停在 error 态，还响一声失败音效——尽管这次失败早在几秒前就被重试救回来了。

同时，`agent_end` 不看 `willRetry`，失败当下也会先弹一次，「自动重试」的计数器旁边同时挂着一条错误 toast。

## 决策

- **`message_end` 是这条草稿的唯一写者，且无条件写**：`pendingAssistantError` 等于「这次 `message_end` 是不是失败」，成功就写 `null`；`lastAssistantIsBody` 同理。旧的 `record_assistant_outcome` 效果被删掉，写者不再分散在 reducer 之外的适配层——那里的「只在有错时写」正是这条 bug 的根。
- **`agent_end` 在 `willRetry === true` 时不上报**：既然重试已经在路上，这次失败还不是结论；重试计数条（`retryInfo`）已经在说这件事。`willRetry` 为假意味着重试配额用完或错误不可重试，此时照旧写 `runtimeError` 并弹 toast。
- **重试耗尽时的错误只报一次**：`agent_end` 已经报过同样的文案时，`auto_retry_end` 只补失败音效，不再弹第二条一模一样的 toast。
- **被救回来的失败仍然留在对话里**：那条失败的 assistant 消息照常进入消息列表，只是不再决定回合结论。

## Considered options

- **保留 `record_assistant_outcome`，只把它改成「成功也写 `null`」**。最小 diff，但同一条草稿仍然有两个写者（reducer 与适配层），下一处「只在某条件下写」的补丁还会造出同样的漏。
- **失败当下就上报，重试成功后再收回去**。用户已经看到 red 的 toast 和 error 标签页，收回去只会像「错误消失了又出现」的空转；错误提示应当只在它成立时出现。
- **重试期间把错误写进 `runtimeError`，靠 `agent_start` 清掉**。退避等待通常有 1–30 秒，这段时间标签页会停在 error 态，而实际上会话还在正常跑。

## Consequences

- 中途失败后重试成功：不弹 toast、标签页不转 error、结束音效按成功处理。
- 重试耗尽：一次 toast、一次失败音效、`runtimeError` 是最终错误文案。
- `agent_end` 与 `agent_settled` 之间的 `runtimeError` 只由「已经定局的失败」写入，标签页 error 态因此只在真的失败时出现。
- `hooks/useAgentSession/events.ts` 少一个 `case`；H5 侧的 `applyEffect` 本来就不处理这条效果，行为不变。
