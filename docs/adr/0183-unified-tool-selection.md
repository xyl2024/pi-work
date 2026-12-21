# ADR-0183: 统一工具选择：常驻清单固定，其余工具按需搜索且说明随结果返回

Date: 2026-12

## 状态

Accepted。修订 ADR-0173（`codemode` / `tool_search` 默认关闭、可选勾选，激活集合按会话工具选择合并）、ADR-0176 / ADR-0177 / ADR-0178（平台能力、联网与庆祝工具的按需曝光路径）、ADR-0182（按需工具的提示词条目进 `<tools>` 段）与 ADR-0115（界面卡片提示形态）。

## 背景

工具集过去有三层可改入口：工作目录一份默认工具集（`cwd-tools.json`）、会话一份侧车（`session-tools/`）、会话输入框还有工具栏选择器，工作目录设置里另有一个「工具」小节。同一个会话声明了哪些工具，取决于当初谁勾了什么；排查「模型为什么没有某个工具」要先翻三层配置。工具集一改，系统提示词的 `<tools>` 段就重新渲染，而 Pi Work 用 `context_with_system` 钩子重写请求头部的 system 消息，任何一次「搜索加载工具」都会让所有 provider 的前缀缓存从开头失效。

按需工具（ADR-0176、0177、0178 的平台能力、联网、庆祝工具与用户扩展的 `deferred` 工具）的说明又散在两头：系统提示词的 `<tools>` 段随加载态变化，`tool_search` 的结果只给一句首行描述，模型拿不到完整 schema 与使用纪律。

## 决策

### 一份常驻清单，其余一律按需

`lib/shared/tool-selection.ts` 的 `ALWAYS_ON_TOOL_NAMES`（`bash`、`powershell`、`wait_command`、`read`、`write`、`edit`、`subagent`、`tool_search`、`codemode`、`ask_user_questions`）是「哪些工具常驻」的唯一真值；`isDeclarableTool` 定义为「名字在清单里且曝光不是 `hidden`」。会话与工作目录不再能换工具集。

名单制的执行点是曝光改写：名单外的工具，曝光一律写成 `deferred`。Pi Work 自有的 `customTools` 在定义处写（`web_search`、`web_fetch`、`celebrate`、`pi_work_ui`、`pi_work_*`），用户扩展经 `DefaultResourceLoader` 加载后在 `extensionsOverride`（`rewriteExtensionToolExposures`）里按同一名单改写；扩展自己标 `hidden` 的工具保持 `hidden`，永远不出现也搜不到。`codemode` 与 `tool_search` 在清单里，曝光保持 `model-only`，每个会话直接声明。

激活集合的合并规则不变（`mergeActiveToolNames`）：按执行配置的工具集算出可声明工具，再并上当前已激活的 `codemode` / `deferred` 工具，保住 pi transcript 的加载态；`_pendingToolNames` 快照与恢复链路沿用 `lib/server/session-tool-loadout.ts`。

### 按需工具的说明随 `tool_search` 结果返回

工具命中后照旧由 pi 的 `setActiveTools` 进入下一次模型请求的工具声明（provider 要求先声明才能调用）。Pi Work 包装 `tool_search` 的工具定义（`builtin-extensions.ts` 的 `withToolSearchGuidance`）：在原结果文本「Loaded N tool(s).」之后，为每个命中工具追加 `## name` 块——工具描述、完整参数 schema 的 JSON 文本，以及它在 `<tools>` 段里的那份提示词条目（snippet、贡献表 guideline、工具附加 guideline，与 `<tools>` 段共用 `renderToolPromptBody`，不再重复 `## name` 标题）。`details.loaded` 的形状不变，展示层照旧从中取加载到的工具名。

系统提示词因此不再随工具加载变化：渲染器（`renderSystemPrompt`）只把常驻工具当输入，`context_with_system` 与 `systemPromptProvider` 都按常驻清单（过执行配置收窄）渲染，不再从 transcript 读已声明工具名。段尾 `Additional tools may be available.`、隐藏工具剔除、prefix 与 override 通道行为不变。加载按需工具不再产生 `available-tools` 段的新增 / 更新，也不再产生「加载工具」的系统提示词批次。右栏真值面板的 `get_tools` 改为返回常驻工具加已加载的非隐藏按需工具及其 schema。

### 前缀缓存的取舍与退化路径

`<tools>` 与 `<rules>` 段现在是稳定前缀：搜索加载工具只表现为请求里的工具声明增量。pi 的 provider 层把工具增量表达为会话中途的 system 消息（Anthropic 的 `tool_addition` / `tool_removal` 块、OpenAI 兼容的 `role:"system"` 加 `tools`），请求头部的工具列表固定，支持这个形态的 provider 前缀缓存不失效。

不支持会话中途加工具的模型，pi 会把工具清单折回请求头部、缓存从头部失效一次——这是 pi 自己的退化路径，Pi Work 不再额外制造头部的失效。取舍是：把说明放进工具结果，模型要读完整说明时多读一段工具结果文本（本来就要读这次工具调用），换来头部提示词对工具加载完全无感。

### 执行配置保留收窄选择

真正无人值守的执行配置——定时任务、H5、开放 API、渠道连接——与子代理档案仍保留自己的工具选择（`toolNames` / `toolSelection` 字段形状不变），语义只是对常驻清单的收窄：选择器只列常驻清单（数据来自 `POST /api/agent/tools`），默认值一律是整份常驻清单（`"all"` 即清单），不再存在按工作目录算的默认工具集。子代理档案的勾选严格等于子会话声明的工具集，不自动附送 `tool_search`，子会话照旧收不到 `subagent`。`set_tools` 会话命令与运行时快照的工具集字段语义收窄为「执行配置下的工具集」，复用会话时照旧下发。

### 用户侧入口删掉，旧数据不动

会话输入框工具栏的工具选择器与它拉取的目录数据、工作目录设置的「工具」小节、`GET/PUT /api/cwd-tools` 与 `lib/server/cwd-tools-config.ts` 全部删除。`session-tools/` 侧车的读写也删掉，只留 `deleteSessionToolSelection` 供删除会话清理。磁盘上已有的 `cwd-tools.json` 与 `session-tools/` 文件不删、不改、也不再读：用户数据不因升级被损坏，老会话按新规则重新声明常驻工具。老会话首次请求如实报出一次系统提示词差异（`available-tools` 段更新），不做基线迁移。旧子代理会话没有配置快照时，原本只有侧车里记的受限工具集能用来恢复；侧车停读之后这份数据就不存在了，所以它们照旧被拒绝继续（`refuseLegacySubagentRestore`）：不拿今天的常驻清单去猜当初的受限工具集，也不把旧会话按完整清单重新打开。

## 考虑过的方案

- **保留 cwd 与会话的工具集，只把按需工具的说明挪进结果**：头部的缓存失效少了一条，但「这个会话为什么和别的会话不一样」仍在，三层配置与选择器也还在。
- **让按需工具也直接声明，不要 `tool_search`**：声明量回到从前，平台能力、联网、扩展工具与 `pi_work_ui` 的上下文成本全部常驻，正是 ADR-0176 / 0177 / 0178 想省掉的那部分。
- **把按需工具的说明留在系统提示词，靠 pi 的中途工具增量保住缓存**：说明只能在 `available-tools` 段里随加载态变化，而 Pi Work 重写的是请求头部的 system 消息，头部一改缓存整段作废；要保住说明就得让它不进头部。
- **命中后用重写 `<tools>` 段的方式把说明补进系统提示词**：同上，每次搜索都改头部，缓存从开头失效。
- **迁移老数据（删掉 `cwd-tools.json`、把侧车清掉）**：用户数据不该因一次规则变更被删除；不读不写已经足够消除旧配置的影响，残留文件由用户自行处理。
- **子代理档案自动附送 `tool_search`**：档案勾什么就声明什么才叫「只读档案真的只读」；要按需加载的用户自己勾 `tool_search`。
- **给没有配置快照的旧子代理会话按常驻清单重新声明工具**：那等于把旧会话当新会话打开，它当初的受限工具集可能比常驻清单窄得多（只读档案变可写）；拒绝继续、让用户新开任务更诚实。

## 后果

- 常驻清单只在一处定义，工具目录 `POST /api/agent/tools` 只返回这份清单（带 schema），各执行配置选择器与测试共用一份真值；`DEFAULT_CWD_TOOL_NAMES` 与按目录的默认工具集删除，分组 / 勾选 / 汇总的共享逻辑继续服务执行配置选择器（`TOOL_GROUPS` 已为空）。
- 模型第一次用某个按需工具要多读一段工具结果（描述、schema、提示词条目）；之后的调用只有工具声明增量。
- 时间线与真值面板里工具相关的变化只剩 `available-tools` 的稳定内容；`tool_search` 的工具行仍显示查询词、加载到的工具名与结果文本，结果变长后自然展开。
- 支持的 provider 上，加载按需工具不破坏前缀缓存；不支持的模型按 pi 的退化路径把工具清单折回头部、缓存失效一次。
- 测试随之改写：`tool-selection.test.ts`（名单、「可声明」判定、激活集合合并、曝光改写）、`tool-catalog.test.ts` 与 `agent-tools-api.test.ts`（目录只剩常驻清单、`get_tools` 含已加载按需工具）、`builtin-extensions.test.ts`（结果文本含描述 / schema / 提示词条目、不进翻译，`details.loaded` 不变）、`subagent-web-tools.test.ts`（旧档案里的按需联网工具留在 allowlist 但不声明）、渲染器与投影测试（按需工具加载不改变提示词、不再有「加载工具」批次）、会话运行时契约（激活集合与分支恢复）、子代理恢复测试（无快照的旧行拒绝继续，不再拿常驻清单兑底），删除 `cwd-settings-tools-section` 与 `/api/cwd-tools` 的测试。
- 词典：`tool_search` 结果里的文本走工具结果通道，不进系统提示词翻译（`builtin-extensions.test.ts` 用 `translateSystemPrompt` 派生中文条目、断言结果文本里没有它）；`<tools>` 段的翻译路径不变。删掉已无引用的默认工具集词条与 `pi_work_list_workspaces` 的默认工具说法。
