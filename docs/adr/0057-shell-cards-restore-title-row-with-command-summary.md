# ADR-0057: shell 工具卡片恢复标题行，命令摘要作为标题正文

Date: 2026-09

## 状态

Superseded by ADR-0058（「标题行左侧是工具名」与「耗时以括号注解显示」两条被取代；命令摘要与 `description` 入参约定继续有效）

## 背景

bash 卡片的标题行被删过两次：`b98ac14c`（bash 块去掉 header、timeout 独立首行）与 `8505ea59`（bash/codemode 耗时改为顶部括号注解，见 `.scratch/timeline-display-gaps/issues/07`）。结果是 shell 卡片与其它工具卡片在「标题行在哪、耗时在哪」上各说各话，而同一份 spec 的 user story 9 要求「bash 卡片与通用卡片在同一个位置显示耗时」。同时 shell 卡片没有位置放「这次调用在干什么」，用户必须读完命令行才能判断。

## 决策

- **shell 是一个工具类别**：`classifyToolCall` 把 `bash` 与 `powershell` 都归为 `shell`，两者共用终端样式内容渲染器与标题行；提示符与语法高亮按工具名切换（`%` / `PS>`）。
- **标题行复用通用块的那一个**：左侧工具名、中间命令摘要、右侧 `(timeout=…, duration=…)` 注解、末尾 chevron。通用块的独立 `<ToolDuration>` 对 shell 关闭，避免耗时出现两次。
- **命令摘要是 shell 工具入参**：`description` 进 `parameters` schema 并附 prompt guideline（5-10 词、主动语态、跟随用户对话语言）。必填只作为模型侧约束，pi-work 不在执行前校验；缺失时标题行回退到命令首行，旧会话零迁移。
- **命令本体留在终端区**：标题行只说「干什么」，命令与输出仍在终端内容里，不在 11px 灰字里被省略号截断。
- **恢复折叠语义、默认折叠**：去掉 200px 限高与渐变展开按钮，展开由标题行承担；运行中的 shell 块同样折叠，不随时间改变默认态。
- **状态行同源**：运行中的「正在执行 …」读同一个命令摘要，缺失时回退既有文案。

## 后果

- pi 的 `bash` / `powershell` 定义由 `lib/server/pi-shell-tools.ts` 同名覆盖（SDK `customTools` 覆盖内置定义），`pi` CLI 自身不受影响；上游若改 schema，这里要跟着同步。
- 耗时展示回到标题行，该格式化入口已随 ADR-0058 移除，耗时改由 `formatToolDuration` 直接提供。
- 旧会话里 shell 卡片的标题行是命令首行；新会话是命令摘要，同一列表里两种文本形态会并存一段时间。
