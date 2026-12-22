# ADR-0184: 按需加载的工具不进入请求声明

Date: 2026-12

## 状态

Accepted。修订 ADR-0173 与 ADR-0183 中「`tool_search` 命中的工具声明到下一次模型请求」的部分；`deferred` 档位、激活态与加载态合并边界不变。

## 背景

`tool_search` 通过 `setActiveTools()` 激活命中的工具，核心把这次激活记成 transcript 里的 system 消息（`toolsAdded`），请求的 `tools` 数组随之增长。在 `openai-completions` 上，模型请求的序列化顺序是 `system → tools → messages`，`tools` 一旦变化，它后面的整段 messages 前缀全部失效：实测 `cr` 从 11264 掉到 7680，命中率从 ~97% 跌到 42%–47%，每次 `tool_search` 都要重新计费整段历史。

## 决策

`lib/server/builtin-extensions.ts` 的 `withToolSearchGuidance` 给 `tool_search` 挂上 `prepareLoadout`，把当前声明里 `exposure` 为 `deferred` 或 `codemode` 的工具全部放进 `hiddenDeclarations`。

- 工具仍是激活态：`getActiveToolNames()`、`/tree` 恢复、`codemode` 的 `callable` 与脚本里的 `ALL_TOOLS` 都不变，执行时按 `context.tools` 查找工具，照常可调。
- 模型看到的定义来自 `tool_search` 结果文本：`appendLoadedToolSections` 已经把 description、完整 parameters schema 与 guideline 附在结果里（ADR-0182 的条目渲染），不需要再进 `tools` 数组。
- 请求的 `tools` 数组、`<tools>` 段与 head 的 `toolsAdded` 因此恒定，system 与 messages 前缀不再被 `tool_search` 打断。

## Considered options

- **让 `tools` 追加在 messages 之后**：序列化顺序由服务端模板决定，客户端改不了。
- **把 `deferred` 工具一次性全部声明**：省掉加载动作，但每个会话都背上全部平台能力、联网与卡片工具的 schema，等于取消按需加载。
- **只在 `openai-completions` 上隐藏**：Anthropic 的 `tools` 也在缓存前缀里，同样会断，按 API 分叉只会让行为不一致。

## 后果

- `tool_search` 不再改变请求声明，命中率不再随加载次数下降；新工具的 schema 仍随结果进入上下文，一次性计费。
- 模型直接调用未声明的工具名：执行侧按 active set 查找，不受影响；OpenAI 兼容与 Anthropic 不校验历史里的 tool name，若某 provider 校验，`tool_search` 命中后需改走 `codemode`。
- `prepareLoadout` 只在 `tool_search` 激活时生效；未启用它的会话行为不变。
