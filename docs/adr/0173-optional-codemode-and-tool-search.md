# ADR-0173: `codemode` 与 `tool_search` 作为可选工具回归

> 修订说明（ADR-0183）：`codemode` 与 `tool_search` 此后都在常驻清单里、每个会话直接声明，不再是可选勾选的工具；会话与工作目录不再能换工具集，按需工具也不仅限用户扩展（还含 Pi Work 自己的平台能力、联网、庆祝与界面卡片工具），命中的说明随 `tool_search` 结果返回而不是进系统提示词。下文保留 ADR-0173 的历史决策记录，`deferred` 档位、加载态合并边界、`codemode` 设置归 pi 与展示投影继续有效。

Date: 2026-12

## 状态

Accepted。部分修订 ADR-0036（MCP 仍移除，`codemode` 回归）与 ADR-0093（`deferred` 档位与 `tool_search` 重新启用，与 `pi_work_call` 的 `search` / `call` 并存）。后续由 ADR-0176 修订：平台能力已拆成 `pi_work_*` deferred 工具，`pi_work_call` 已删除。

## 背景

ADR-0036 把 MCP 面板与 `codemode` 一起删掉，理由是 MCP 的镜像 loader / 写盘路径是上游字段变化的回归面，而 `codemode` 把「写一段代码再执行」叠在 `bash` 之上、上下文成本与执行面更大。ADR-0093 顺带放弃了上游 `tool_search` 的 `deferred` 档位，因为「已加载」是会话状态，要跟 `/tree`、恢复、fork 一起维护。

这两个理由各自成立，但把它们合在一起读，结论下得过宽了：

- `codemode` 的成本不是常驻的，它只在用户显式勾选时才进工具声明，和 `bash` 的取舍可以由用户按 cwd / 会话决定，不该由产品替他决定；
- `deferred` 的「已加载」状态其实已经由 pi 写在 transcript 的系统消息里，分支与恢复的正确性本就是 pi 的责任，Pi Work 需要维护的只是「不要在自己的激活重算里把它抹掉」；
- 平台能力的 `search` / `call` 是 `pi_work_call` 内部的能力检索，与工具级的按需声明解决的是两个不同问题，前者没有理由排除后者。

同时守住原来的一半：MCP 面板、MCP 配置读写与 `/api/mcp` 一条都不回来；新 cwd 的默认工具集仍是核心五件套；`ToolSelection` 的形状与各执行配置的形状不变。

## 决策

### 两个工具默认关闭，可选启用

- `lib/server/builtin-extensions.ts` 的 `builtinExtensionFactories()` 是唯一的内置扩展列表，现在返回 `[createCodemodeExtension(), createToolSearchExtension()]`。`rpc-manager` 的 `resourceLoader.extensionFactories` 与工具目录探测都只从这里取，MCP 扩展不注册。
- 两个工具出现在工具目录（user 与 subagent 两种 source、visual replies 开关不影响）、工作目录默认工具设置、会话工具选择器与自定义子代理档案的工具选择里，用的是普通可声明工具的路径：`exposure` 为 `model-only`，参与 `"all"` 与通配符展开。
- 默认都不勾选：它们不进 `DEFAULT_CWD_TOOL_NAMES`（新 cwd 仍是 `bash` / `read` / `edit` / `write` / `wait_command` / `pi_work_ui`），四个内置子代理档案的默认工具集也不变。没有勾选的会话，工具清单、系统提示与行为与引入前逐项一致。
- 工具目录不再手抄 pi 的工具描述：`builtinExtensionToolDefinitions()` 用一个只捕获 `registerTool` 的假 `ExtensionAPI` 遍历工厂，拿到工具名、description、parameters 与 exposure，不启动运行时、不执行脚本、不联网。

### 与平台能力 `pi_work_call` 并存，不拆

`pi_work_call` 的 `search` / `call` 保持 ADR-0093 的形态：一个工具、两个动作、能力 schema 随 `search` 结果返回、不建会话状态。工具级的按需声明是另一层——它决定的是「哪些工具进入下一次模型请求的声明」，与平台能力能不能被检索、能不能被调用无关。两者共用「按需」这个词，但不是同一个机制，文档与术语里不混称（见 `GLOSSARY.md` 的**工具曝光**与**按需工具**）。

### 不把任何 Pi Work 内置工具改成按需工具

- `tool_search` 只检索用户自己安装的扩展里 `codemode` / `deferred` 曝光的工具，Pi Work 自有工具的 `exposure` 保持现状，因此它不会把 Pi Work 自己的工具变成可选加载项；
- `codemode` 脚本可调用的集合由 pi 决定：已激活的直接声明工具，加上所有 `codemode` / `deferred` 曝光工具（脚本里可用 `searchTools()` / `ALL_TOOLS` 发现没有列进脚本声明的按需工具）。脚本内的调用继续走 pi 的正常工具管线，不构成绕过审批的后门；
- 因此这次接入不改变任何 Pi Work 内置工具的上下文成本，也不给工具选择器加「关 / 直接声明 / 按需加载」三态。

### 设置归 pi

`codemode.mode`、`codemode.inlineBudget` 与是否向脚本暴露 `models` 都由 `createCodemodeExtension()` 读 pi 自己的设置管理器。Pi Work 不新增镜像设置项、不写 pi 的 `settings.json`，命令行与 Web 端共用一份配置。

### 工具选择的合并边界

这是本次唯一有状态的部分，规则是一条：

- 每次重算激活集合时，先按会话工具选择算出**可声明**工具（`direct` / `model-only`，走既有 `expandToolSelection` 与顺序），再并上「当前已激活且曝光为 `codemode` / `deferred`」的工具（`hidden` 不算）。实现在 `lib/shared/tool-selection.ts` 的 `isRetainableTool` 与 `mergeActiveToolNames`。
- 合并用于所有会重写激活集合的时机：会话启动激活、`set_tools`（会话工具选择变更）、沙箱模式刷新系统提示、`/tree` 导航之后。前两处与沙箱模式刷新都经 `rpc-manager` 的 `applyActiveTools()`，启动在 `startAgentSession` 末尾，`/tree` 由 pi 先恢复目标分支的 transcript 工具加载态、再并入 Pi Work 的直接工具选择。
- 没有按需工具被激活时，合并结果与引入前的逐项重算完全一致——这一点由既有断言原样保留来保证。
- pi 的 `_pendingToolNames`（transcript 已声明、尚未注册的按需工具）没有公开 getter，且 `setActiveToolsByName` 移除某个 restored 工具时会把它清空；Pi Work 在 `lib/server/session-tool-loadout.ts` 里集中做调用前快照、调用后恢复仍未知的 pending 名字，所有重算入口都走这一处。子代理的 allowlist 模式（`tools` 传给 `createAgentSession` 使 `usesDefaultTools=false`）在 `createAgentSession` 之后显式触发 pi 自己的 transcript 恢复入口再走同一合并规则，保留 allowlist 收窄，不绕过档案工具集。

### 展示

`lib/shared/tool-call-display.ts` 把 `codemode` 与 `tool_search` 投影成专用图标、标签、摘要与面板数据：`codemode` 面板带脚本文本、结果文本、结果是否为空、错误状态、从 `details.calls` 防御式解析的嵌套调用（id、name、args 摘要、状态、耗时、错误、费用）与截断输出路径；`tool_search` 摘要取查询词，面板带查询词、`details.loaded` 里的工具名与结果文本。`components/chat/message-view/blocks.tsx` 据此渲染：`codemode` 用代码块卡片（JavaScript 高亮、结果接在源码下方、超长折叠遮罩、嵌套调用紧凑行、失败保留部分输出），`tool_search` 用专用工具行列出加载到的工具名。

## Considered options

- **完全维持 ADR-0036 与 ADR-0093 的结论。** 用户装了带 `deferred` 工具的 pi 扩展，在 Pi Work 里永远看不见那些工具；`codemode` 这种纯上下文成本的取舍也交不由用户决定。
- **恢复 MCP 一并回归。** MCP 的镜像 loader 与写盘路径是把上游字段变化变成回归的那一层，与 `codemode` 是两件事；这次只回来两个工具，不带回刚拆掉的界面。
- **给 Pi Work 内置工具也做按需加载（defer `subagent`、`pi_work_call` 之类）。** 能省声明量，但要改 `ToolSelection` 形状与各执行配置（H5、定时任务、开放 API、微信连接）的解析，且会让工具选择器需要三态；当前收益不值得这些改动面。
- **把 `codemode` / `tool_search` 放进新 cwd 默认工具集。** 认它们是核心工具就得让每个新会话背上额外声明与 QuickJS 运行时；它们是可选能力，默认关闭才印证「不影响既有会话」。
- **在 Pi Work 设置界面镜像 `codemode.mode` / `inlineBudget`。** 两份配置必须同步，而 pi 的 `settings.json` 是单一真值；镜像只会让命令行与 Web 端出现分叉。

## 后果

- 新 cwd 默认工具集、`ToolSelection` 形状、四个内置子代理档案与各执行配置的形状都不变，不需要任何配置迁移。
- 工具目录的条目由 pi 的注册结果派生，上游改动工具描述时 Pi Work 自动跟随；代价是目录探测与工具名列表之外，Pi Work 不再掌握内置扩展的工具形状。
- `tool_search` 的「已加载」状态放在 pi 的 transcript 里，`/tree` 与恢复的正确性依赖 pi 的恢复逻辑；Pi Work 的责任是不在自己的重算里抹掉它。已加载工具只按分支恢复，跨分支不共享。
- 未勾选这两个工具的会话零成本。自定义子代理档案可以勾选它们，内置档案不会悄悄变贵。
- `codemode` 的 QuickJS worker 与 wasm 资源由 pi 包提供，需要在外置依赖布局下能解析到 worker 入口（由 `builtin-extensions.test.ts` 断言）。
- 测试覆盖按接缝铺开：工具目录（两种 source）、会话运行时契约（`set_tools` / 沙箱模式刷新 / `navigate_tree` 保留按需工具、无按需工具时与旧行为一致）、装配工厂列表、展示投影与 jsdom 渲染，另加默认值、平台能力、子代理档案与 MCP 移除的回归守卫。
