# ADR-0178: celebrate 改为 `deferred` 工具

> 修订说明（ADR-0183）：`celebrate` 仍是 `deferred` 按需工具，按需规则统一到常驻清单；命中的描述、schema 与提示词条目随 `tool_search` 结果返回，不再进系统提示词。下文保留 ADR-0178 的历史决策记录，`promptSnippet` 与展示层映射继续有效。

Date: 2026-12

## 状态

Accepted。沿用 ADR-0176、ADR-0177 的 `deferred` 曝光路径。

## 背景

`celebrate` 是纯视觉的庆祝动画，调用本身没有任务价值，却随着可声明工具一起进入每次模型请求的声明。ADR-0176 与 ADR-0177 已把平台能力与联网工具改成 `deferred`，由 `tool_search` 按需加载；`celebrate` 继续常驻声明不再必要。

## 决定

- `celebrateTool` 的 `exposure` 改为 `"deferred"`，不出现在可声明工具目录、会话工具选择器与子代理档案工具选择里。
- 描述里带 `Search terms:` 中英文检索词，便于会话启用 `tool_search` 后按查询命中；加载态与分支恢复交给 pi 的 transcript。
- `promptSnippet` 与展示层映射保持不变。

## Consequences

- 默认会话与既有工具选择不再声明 `celebrate`，只有会话启用 `tool_search` 并命中后才会进入下一次模型请求。
- 工具目录与执行配置形状不变，不需要配置迁移；`celebrate` 历史记录仍按既有展示与去重逻辑处理。
