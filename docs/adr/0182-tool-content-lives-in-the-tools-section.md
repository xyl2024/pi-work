# ADR-0182: 工具内容统一进 `<tools>` 段

> 修订说明（ADR-0183）：`<tools>` 段此后只列常驻清单里的工具；按需工具的 snippet、贡献表 guideline 与工具附加 guideline 不再进系统提示词，改由 `tool_search` 结果用同一个条目渲染在命中时返回（走工具结果文本，不进提示词翻译）。下文保留 ADR-0182 的历史决策记录，条目结构、贡献表角色与段词汇继续有效。

Date: 2026-12

## 状态

Accepted。修订 ADR-0115 的界面卡片提示块形态与 ADR-0180 的段序、段清单；投影、注入与段机制不变。

## 背景

同一个工具的使用说明散在三处系统提示词段里：`<tools>` 只列一句 snippet，工具的 guideline 混在 `<rules>` 里与全局规则排在一起，`ask_user_questions`、`subagent`、`pi_work_ui` 的专属指引又以独立块挂在追加区（会话工具段、界面卡片段）。模型读一个工具的说明要在三段之间来回对照；时间线与真值面板上看到的也是「加载工具 / 加载准则 / 会话工具 / 界面卡片」四段彼此分离的变化，说不清一次工具集变动到底让模型看到了什么。

## 决策

### 每个工具的内容都在它的条目下

`<tools>` 段的每个工具条目以 `## name` 小标题开头，空行后是 snippet 段落；有 guideline 时再空一行，每条 guideline 一行、以 `- ` 开头（多行 guideline 的续行保持其自身缩进）。条目之间以空行分隔，条目顺序跟随会话声明的工具集顺序；条目内部顺序固定为 snippet → 贡献表 guideline → 工具附加 guideline。没有贡献 snippet 的未知工具不出现，也不贡献它的 guideline；隐藏工具（`hiddenTools`）剔除后整条内容一起消失。

贡献表 `PI_WORK_TOOL_PROMPT_CONTRIBUTIONS` 保持「工具声明抄本」角色：snippet 与工具声明的 `promptGuidelines` 逐字一致，契约测试不变。新增独立的工具附加 guideline 来源 `toolAppendedGuidelines(name, options)`，按工具名返回 guideline：`ask_user_questions` 的完整准则、`subagent` 的动态指引（`subagentToolGuidelines(profiles)` 按当前配置的档案清单生成，档案清单保留为 `subagent_name` 准则下的嵌套子列表，缩进一层）、`pi_work_ui` 的 4 条增量指引。三个追加块原来的整块常量 / 函数改为逐条来源，去掉标题行。

`pi_work_ui` 的增量指引只保留 4 条：何时用卡片、OpenUI Lang 语法、一张卡优先、成功只回一行确认；与贡献表重复的 `list` 顺序与 render 自纠两条删掉。`visual_replies` 开关继续门控这 4 条：关闭时 `pi_work_ui` 条目仍列 snippet 与贡献表 guideline，只是不再附带卡片指引（工具注册、目录与开关同开同关的语义不变，见 ADR-0115）。

### `<rules>` 只剩非工具级规则

`<rules>` 段保留，但只含对所有工具成立的规则：bash / powershell 缺 grep、find、ls 时的集合级文件操作规则、固定两条全局规则、传入的 `promptGuidelines`；工具级 guideline 不再进 `<rules>`。

### 通道与段序

默认通路段序为前言 → 工具清单 → 规则 → pi 文档 → 追加区（角色、覆盖内容或追加系统提示词基底、沙箱、记忆提要）→ 项目规则文件 → 技能 → 工作目录 → 注入区；追加区不再有会话工具段与界面卡片段。prefix 通路同样渲染完整 `<tools>` 段，因此提问与子代理指引在 prefix 通道也出现；剥离预置段时 `Available tools:` 下的工具条目不变，只做既有的纯文本改写。override 通路不渲染工具段，也不出现任何卡片指引，只保留运行必需的 Pi Work 段（角色、覆盖内容、沙箱、记忆提要）。无工具时的提示词隐藏门控与段尾 `Additional tools may be available.` 保持不变。

### 段词汇保留但不再产生新段

工具相关内容只产生 `available-tools` 一个段（段 id、段名与批次标签不改）；`guidelines` 段保留，但只含非工具级规则。`session-tools` 与 `visual-replies` 不再产生新段，但保留它们的段 id、标签键、批次标签、真值面板 focus 映射与词典词条，供历史条目重放时仍显示原段名。老会话首次投影如实报出一次与旧提示词的差异（旧段 removed、`available-tools` 与 `guidelines` updated），不做基线迁移。

### 翻译词典逐条化

三个整块条目按行拆成逐条词典条目，沿用现有译文；工具条目下的 guideline 走现有逐条翻译。不再出现的标题行与两条被删重复指引的译文条目一并删除。

## 考虑过的方案

- **保留会话工具段与界面卡片段，只把 guideline 挪进 `<tools>`**：工具的说明仍散在两处，模型与读者仍要在工具清单和追加区之间对照，统一的收益只剩一半。
- **把工具附加指引并入贡献表**：贡献表是 pi 1.8.0 工具声明的抄本，契约测试逐字校验；提问准则、子代理指引与卡片指引是 Pi Work 自写内容，且子代理清单要按当前配置动态生成、卡片指引受开关门控，混进抄本会让契约测试失去意义。
- **prefix 通道保持只列工具名或跳过工具指引**：通道不该决定模型能不能看到提问与子代理指引；完整工具段在三通道的行为边界只剩「override 整段覆盖」。
- **删掉 `session-tools` / `visual-replies` 的段词汇**：历史时间线块与真值面板条目会退化成裸 id 或无法映射 focus；段词汇是重放格式，保留成本只是映射表与词典词条。
- **给老会话做提示词基线迁移**：模型看到的提示词确实变了，掩盖差异不如如实报一次。

## 后果

- 模型在一个工具条目下读全描述、准则与专属指引；时间线与真值面板里工具相关的变动只出现 `available-tools` 一条。
- 贡献表继续只抄工具声明，工具附加指引走另一来源，两类内容的作者与测试方式分开。
- 老会话重载后的首次请求报一次差异；历史里已有的 `session-tools` / `visual-replies` 更新块仍按原段名重放。
- 词典从整块替换退为逐条命中，工具条目下的 guideline 走与其它 guideline 相同的翻译路径。
