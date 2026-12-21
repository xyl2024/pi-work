# ADR-0177: 联网工具改为全体会话的按需工具，移除 web_searcher 档案

> 修订说明（ADR-0183）：联网工具仍是全体会话注册的 `deferred` 按需工具，按需范围统一到常驻清单；命中的描述、schema 与挂在 `promptGuidelines` 上的联网纪律随 `tool_search` 结果返回，不再随工具声明进系统提示词（先并入 `<tools>` 段，再由 ADR-0183 移出提示词）。下文保留 ADR-0177 的历史决策记录，全体会话注册、检索词与 `web_searcher` 移除继续有效。

Date: 2026-12

## 状态

Accepted。修订 ADR-0026 中「只有子代理源注册」「内置 web_searcher」「联网提示词走自定义系统提示段」三条结论。

## 背景

ADR-0026 把 `web_search` / `web_fetch` 限定为子代理专用工具，并为此配了内置 `web_searcher` 档案与一套自定义 `web-guidance` 系统提示段。ADR-0176 把平台能力拆成 `pi_work_*` 的 `deferred` 工具后，联网工具继续单独占一条路径就显得多余：普通会话要联网只能绕道子代理，子代理之间还得各自维护工具集，而 `web_search` / `web_fetch` 本身已经是自包含的自定义工具，没有理由只属于一种会话来源。

## 决定

- **两个联网工具改为所有会话注册。** `rpc-manager` 创建会话时无条件把 `webTools` 放进 `customTools`，工具目录探测也一并包含它们；`subagentWebTools(source)` 与按来源分流的逻辑删除。
- **曝光改为 `deferred`，与 `pi_work_*` 一致。** 它们不出现在可声明工具目录、会话工具选择器与子代理档案工具选择里，只能由会话启用 `tool_search` 后按查询命中进入下一次模型请求；描述里带 `Search terms:` 便于 BM25 索引中英文检索词。已加载状态跟着 pi 的 transcript 加载态与分支恢复，Pi Work 的激活重算只保留已激活的 `deferred` 工具。
- **使用纪律挂在工具的 `promptGuidelines` 上。** pi 在工具被声明后把指南写进系统提示的规则区，因此删除 `web-guidance` 系统提示段、`webGuidance` 会话字段、段的标签与上下文面板映射，以及对应的整块提示词词典条目；词典改为逐条翻译指南。
- **删除内置 `web_searcher` 档案。** `BUILTIN_SUBAGENT_SEEDS` 回到三个档案，`SUBAGENT_WEB_SEARCHER_TOOL_IDS` 删除。种子版本从 2 升到 3：升级事务在所有种子写入后删除 `builtin = 1` 的同名 `web_searcher`，用户自建的同名档案（`builtin = 0`）不动；升级后不会重新补插。

## Consequences

- 普通会话、定时任务与子代理会话用同一份注册与发现规则；会话遍历所有工具时能看到两个 `deferred` 工具，但它们默认不激活，也不占声明预算。
- 联网指南只在工具真正被加载后出现，不再依赖会话工具选择是否写了这两个名字；覆盖模式系统提示词同样由 pi 的规则区收到指南。
- 既有版本 2 数据库里的内置 `web_searcher` 在升级时被删除，用户自建同名档案保留；旧子代理档案工具集里残留的 `web_search` / `web_fetch` 因曝光为 `deferred` 不再作为可声明工具激活，与 ADR-0011 的遗留名称处置一致。
- 测试随之改写：`web-tools.test.ts` 钉两个工具都注册且 `deferred`、带检索词与指南；`subagent-web-tools.test.ts` 钉工具选择不激活它们、已加载的保留；`tool-catalog.test.ts` 与 `agent-tools-api.test.ts` 钉所有来源的目录都不列它们；`subagent-profiles-store.test.ts` 钉版本 1 / 2 / 3 的种子与移除；提示词相关测试不再断言 `web-guidance` 段。

**参见**：ADR-0026（被本文修订）、ADR-0176（`pi_work_*` 的 deferred 模式沿用）、ADR-0173（`tool_search` 与 deferred 加载态）。
