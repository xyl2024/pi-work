# ADR-0059: 模型调用指标属于 turn，不属于 message

日期：2026-11-26

## 背景

`/api/token-audit/message-metrics` 最初按 `message_id` 返回指标，前端每条 assistant 消息都渲染一整套：`provider - model`、TTFT/TPS 徽章、动作行（复制 / 分享卡片 / 下载请求体 / 朗读）、`UsageIcons` + 时间戳。一轮里往往有多个 model call（工具调用循环），于是同一段回答前后堆着一模一样的一片元信息；被折叠进 `ProcessDetailsGroup` 的中间步骤展开后又是同样一套。

指标本身的采集口径是「一次逻辑 model call」（见 `.scratch/server-model-call-metrics/spec.md`），与界面的 turn 结构不是一回事。旧的查询把同 `message_id` 的多条调用压成一条（后者覆盖前者），因此界面既多余、又不准。

## 决策

- **展示单元是 turn**：`user` 消息锚定的那一整段为一轮。模型名、TTFT/TPS、动作行、用量只在「本轮当前最后一条 assistant 消息」上出现；turn 结束后它自然就是最终回答。其中间步骤（process 步骤）不渲染 header 与动作行。
- **TTFT 取算术平均，TPS 取 token 加权**（ΣoutputTokens / ΣgenerationDuration），与状态栏 `summarizeSessions` 同一口径；生成窗口短于 200ms 的调用不参与 TPS，与状态栏一致。
- **token / 成本 / 时长取本轮合计**，因为可加；`UsageIcons` 的 tooltip 追加「本轮」表明口径。
- **聚合在客户端做**：接口改为一次返回**每条调用一行**（不再按 messageId 去重），`lib/shared/turn-call-metrics.ts` 的 `summarizeTurnCallMetrics` 从消息列表与指标表中算出每轮汇总，`lib/shared/model-call-metrics.ts` 的 `aggregateCallMetrics` 负责平均与加权。这样 turn 边跑边推进（最后一条 assistant 消息在变）时不需要重新请求，也顺手修掉了同 messageId 调用被覆盖的问题。
- **只在轮结束时出现**：整轮还在跑（含流式输出中）时，最后一条 assistant 消息同样不渲染 header 与动作行；轮结束后一次性出现。流式期间的 token 与 t/s 估算一并删除（曾按字符数 /4 估算，与服务端真实指标本就对不上）。

## 取舍

- 中间步骤丢掉「这条消息自己的复制 / 朗读」，只保留最终回答的那一份。丢失的是低频诉求，换来的是一屏里只有一处元信息。
- 一轮没有最终回答（例如只跑工具就结束）时，聚合落在该轮最后一条 assistant 消息上——最后一条 assistant 是一个规则，不再额外区分「有没有答案」。
- 徽章会随新消息出现往下搬一次，这是消息本身的更新，不是元素跳动。
- 流式期间没有任何元信息，正在输出时能看的只有正文与流式光标。
- 分享导出的 PNG 现在印的是本轮合计，而不是单条消息的量；导出的仍是一张语义自洽的卡片。

## Considered options

- **后端按 turn 聚合出接口。** 前端需要知道 turn 的 messageId 集合，turn 还在推进时集合一直在变，等于每来一条消息多打一次请求；而一次拉回整轮的原始调用只是几行数据。
- **前端按 per-message 指标取平均、不新增聚合层。** 省掉一个函数，但同一条消息里的多次调用（重试、内联工具）会静默丢失，平均值没有解释力。
- **TPS 用「每条调用 TPS 的平均」。** 长调用与短调用被同等加权，短调用抖动会放大误差；且与状态栏的 TPS 会给出两个不同的数。
- **中间步骤「悬停才出动作行」。** 引入第二个交互层，且中间步骤的复制 / 分享诉求本来就弱。
