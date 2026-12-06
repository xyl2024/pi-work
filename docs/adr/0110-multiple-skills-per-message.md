# ADR-0110: 一条消息可以调用多个技能，展开由 Pi Work 做

Date: 2026-12

## 状态

Accepted。

## 背景

`/skill:name` 的展开在 pi SDK 的 `_expandSkillCommand` 里，它只认消息开头的那一条：`/skill:a /skill:b 任务` 会把 `/skill:b 任务` 当成 `a` 的参数，`b` 永远不会展开。Pi Work 的输入框也配合这个限制，技能 chip 是单值，选第二个就替换第一个。

## 决策

**输入框可以选多个技能，消息里排成 `/skill:a /skill:b 用户文本`。**

**展开改由 Pi Work 在发送前完成**，不再依赖 SDK 的单条展开：`lib/shared/expand-skill-commands.ts` 把开头连续的技能命令逐个换成 `<skill name location>` 块，块间与用户文本之间用空行分隔，块的外形与 SDK 逐字一致；`lib/server/expand-message-skill-commands.ts` 负责按名字读 SKILL.md 并剥掉 frontmatter。`prompt`、`steer`、`follow_up` 三条入口都过这层展开。

**同一个技能在一行里只展开一次。** 去重在三处都成立：选择时不重复加 chip、构造消息时按 command 去重、展开时按名字去重。

**未知技能原样留着。** 名字找不到或文件读不出来时，命令文本按原样留在消息开头，SDK 会把它当作未知技能透传，不会吞掉用户写的东西。

**展示层认识多个块。** `parseSkillBlocks` / `parseSkillCommands` 返回名字列表与用户文本；历史消息里回显的多个 `<skill>` 块渲染成多个 pill，展开时显示各块正文。乐观插入的 `/skill:...` 原文与服务端回显的块靠「名字列表 + 用户文本」对齐后替换。

## 取舍

- 展开逻辑与 SDK 的格式重复了一份（块头、`References are relative to` 那行）。升级 SDK 若改这行，Pi Work 要同步；换来的是多技能能力不依赖上游。
- 解析只认消息**开头**连续的技能命令，出现在用户文本中间的 `/skill:x` 是普通文字。这与「技能命令是前缀，后面才是任务」的语义一致。

## 后果

- 服务端每个会话启动时快照一份技能列表（`skillSources`），会话生命周期内新增的技能要新开会话才能用斜杠调用。
- 未启用模型调用的技能（`disable-model-invocation: true`）只要有文件，仍可被 `/skill:name` 展开，与 ADR-0109 的手动调用语义一致。
