# 0066 Agent语言：系统提示词翻译走词典子串替换

日期：2026-07-18

## 背景

新增「Agent语言」设置（`agent_language`，区别于界面语言）：界面语言管 UI，Agent语言管发给模型的系统提示词。pi 内核生成的系统提示词全英文，pi-work 注入的块（角色块、ask_user_questions、subagent、web 工具、pi-work-ui、assistant 覆盖词）也是英文。

## 决策

- 在 `before_agent_start` 最后追加一个翻译扩展：`agent_language` 为 zh 时对最终系统提示词整体做词典替换；en 时原样返回。
- 词典按来源拆两份：`dict-pi-core.ts`（pi 内核）与 `dict-pi-work.ts`（pi-work 注入块），条目为 `{ en, zh }` 精确英文子串 → 中文，按长度降序替换。
- key 用「子串替换」而不是按段落重写：docs 段含运行时路径插值、pi-work-ui 块含 marker 插值、tools 行有工具名前缀，整段重写难以穷举形态；整句/整块优先（长 key 先替换，天然压住短 key 的重复命中）。
- 用户内容（AGENTS.md、memory 索引、subagent profile 描述、skill 正文）不进词典；与词典句恰好逐字相同的英文会被顺带翻译，属可接受副作用。
- key 本身已是中文的条目（agent-skills description）允许 `en === zh`，替换为幂等。

## 后果

- 内核或 pi-work 改提示词英文原文时需同步更新词典，未命中部分保持英文（渐进回退，不报错）。
- 翻译只作用于系统提示词正文，不覆盖工具参数 schema 与错误消息，属后续范围。
