---
name: skill-creator
description: 创建新 skill、改写已有 skill。当用户说"做一个 skill"、"把这套流程记成 skill"、"改改这个 skill"、"这个 skill 怎么老是不触发"时使用。
disable-model-invocation: true
---

# Skill Creator

skill 就是一个目录，核心是 `SKILL.md`。pi-work 只把 frontmatter 的 `name`、`description` 和文件路径注入系统提示词，模型觉得相关才去 `read` 正文。所以 description 写砸了，skill 就等于不存在。

三步：问清意图 → 写草稿 → 校验交付。

## 1. 问清意图

如果用户说"把刚才这套记成 skill"，先翻当前会话：用了哪些工具、什么顺序、用户纠正过什么、输入输出长什么样。从对话里能提取的就别问。

必须问清的：这个 skill 让 pi-work 干什么、什么时候该触发（用户会怎么开口）、输出长什么样、什么算做对、有没有依赖（API key、外部命令、网络）。

先判断该不该建：能用一句话说清的事不需要 skill；项目常驻规矩进 `AGENTS.md`；固定流程、成段知识、需要脚本配合的才值得做 skill。已有 skill 能覆盖就改它，别新建重复的。

## 2. 选位置

| 场景 | 目录 |
| --- | --- |
| 项目专用（默认） | `<当前目录>/.agents/skills/<name>/` |
| 所有项目通用 | `~/.pi-work/skills/<name>/`（或 `~/.agents/skills/<name>/`） |

目录名用 kebab-case，和 frontmatter 的 `name` 一致。用户没指定就用项目级。

要提前告知用户：skill 目录在**会话启动时**扫一次，本会话里新建的 skill 不会出现在当前会话的 `<available_skills>` 里，新开一个会话才生效。

## 3. 写草稿

### frontmatter

pi-work 只认三个字段：

| 字段 | 说明 |
| --- | --- |
| `name` | kebab-case，≤64 字符；缺省用目录名 |
| `description` | 必填，≤1024 字符，不能有尖括号；缺了就不加载 |
| `disable-model-invocation` | `true` 时不进系统提示词，只能 `/skill:name` 手动调用 |

`allowed-tools`、`license`、`metadata` 这类字段 pi-work 一律忽略，别写。

### description 决定触发

写清"做什么"+"什么时候用"，用用户自己的说法，覆盖同义表述。宁可稍微主动一点，模型倾向于少用而不是多用 skill。

```
好：把 PDF 表格抽成 CSV，并核对行数。当用户给出 PDF、要求"导出表格"、"提取数据"或抱怨手工抄表时使用。
差：处理 PDF 文件。
```

重名和近义 skill 会互相抢触发：看一眼同名目录和现有 skill 列表再定名。

### 正文

- 解释"为什么"比堆 `必须`/`一定`/`ALWAYS` 有效，模型有推理能力，给它理由它才能泛化。
- 具体步骤给具体的，别写"适当处理"。容易踩的坑、用户纠正过的点，单独列出来。
- 正文控制在 500 行内。超了就把细节拆到 `references/`，正文只留指针和使用时机。
- 脚本放 `scripts/`，用零依赖 python3 或 bash，在正文里写清调用方式和输出格式。
- 模板、图标这类产物放 `assets/`。
- 正文里的相对路径以 SKILL.md 所在目录为基准，让模型用绝对路径调用。

```
<name>/
├── SKILL.md
├── references/   需要时再读的长文档
├── scripts/      确定性步骤交给脚本
└── assets/       输出要用的模板
```

## 4. 校验交付

```bash
python3 <本 skill 目录>/scripts/validate.py <skill 目录>
```

有错误必须修；警告自己判断，`name`、`description` 相关的警告不要放过。

然后告诉用户怎么用：新开一个会话后自然语言就能触发，或者 `/skill:<name>` 强制调用。只想让它成为一个只能手动调的命令，就在 frontmatter 加 `disable-model-invocation: true`（这种 skill 不会出现在 `<available_skills>` 里）。

## 附：触发不准

`description` 是唯一线索。先自查：有没有覆盖用户的实际说法、有没有说清不适用的场景、是不是太长以至于关键信息被埋。

想验证得靠用户新开一个会话试 —— 当前会话看不到新建的 skill，自己试是假信号。

想批量看的话，可以派一个 implementer 子代理做抽检：给它现有 skill 的 name + description 列表，加 20 条真实口吻的 query（一半该触发、一半是"沾边但不该触发"的近似干扰项），让它逐条判断该用哪个 skill。这是代理判断，不等于真实触发，但足够暴露明显的描述错误。

## 附：想真跑一次

用户想确认流程跑得通，派一个 implementer 子代理，把 SKILL.md 的绝对路径写进 prompt 让它自己 `read`，然后给一句真实任务，看它照不照着做。跑一次就够，不用打分、不用做对比表。
