# ADR-0176: 平台能力拆成 `pi_work_*` 工具，经 `tool_search` 按需加载

> 修订说明（ADR-0183）：`pi_work_*` 仍是 `deferred` 按需工具，但「哪些工具按需」改由常驻清单一条规则统一裁定（名单之外的曝光一律改写成 `deferred`）；命中的描述、schema 与提示词条目随 `tool_search` 结果返回，不再进系统提示词。下文保留 ADR-0176 的历史决策记录，单注册表、命名与展示层按前缀识别继续有效。

Date: 2026-12

## 状态

Accepted。修订 ADR-0093 与 ADR-0173 中「平台能力不拆成独立工具、不改成按需工具」的结论。

## 背景

ADR-0093 把十二个平台能力收进一个 `pi_work_call` 工具，用 `search` / `call` 两个动作按需读取 schema。这套设计避开了会话加载态，但模型侧仍然常驻一个 `pi_work_call` 工具声明，且每次使用平台能力都要经过一层自建分发与校验。ADR-0173 已经把上游的 `deferred` 曝光与 `tool_search` 请回来，只是当时没有把 Pi Work 自己的平台能力接进去。

## 决定

- **每个平台能力注册成独立工具，名字统一为 `pi_work_<能力名>`。** 例如 `pi_work_list_recent_sessions`、`pi_work_send_wechat_message`。参数 schema 就是该能力自带的 schema，使用纪律挂在工具的 `promptGuidelines` 上。
- **删除 `pi_work_call` 与其 `search` / `call` 动作、自建检索和 `pi-work-call-actions`。** 能力的检索词写进工具描述，由 `tool_search` 的 BM25 文档统一索引，不再维护第二套搜索。
- **所有 `pi_work_*` 工具的曝光都是 `deferred`。** 它们默认不进声明，也不出现在可声明工具目录与会话工具选择器里；只有在会话启用了 `tool_search` 并被查询命中后，才由 pi 加入下一次模型请求的声明，并随 pi 的 transcript 加载态在分支间恢复。
- **注册与执行沿用现有单注册表。** `platform-capabilities.ts` 仍是名字、摘要、检索词、schema、纪律与执行的唯一真值；`pi-work-tools.ts` 从它派生工具定义，校验参数后调用能力的 `run`。
- **展示层按 `pi_work_` 前缀识别平台能力工具。** 图标与标签不再依赖 `pi_work_call` 的专用分支；旧的 `pi_work_call` 历史会话走通用参数面板。

## Consequences

- 模型不再常驻 `pi_work_call` 的声明；平台能力工具进入上下文的前提是会话启用了 `tool_search` 并被检索命中。
- 不再有 `unknown_capability` 这种运行期分发错误：工具名本身就是能力名，调用不存在的工具由 pi 的工具声明层处理。参数不合 schema 仍由 schema 校验拒绝，`runPiWorkTool` 直调时保留 `invalid_arguments` 与字段路径信息。
- 平台能力的工具描述会带上摘要与检索词，供 `tool_search` 命中；这段文本只在工具加载前用于检索，不占用默认会话的声明预算。
- 会话工具目录、默认工具集与执行配置的形状不变，不需要配置迁移。
