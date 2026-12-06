# ADR-0109: 技能的模型调用开关写回 SKILL.md frontmatter

Date: 2026-12

## 状态

Accepted。修订 ADR-0014 的「启用状态是 `config.yaml` 的覆盖项」。

## 背景

ADR-0014 让技能面板的模型调用开关只写 `config.yaml` 的 `disabled_skills[cwd]`，把 SKILL.md frontmatter 的 `disable-model-invocation: true` 当作只读：服务端遇到它就返回 409，界面上显示一个锁死徽标，开关直接禁用。

结果是同一个布尔值有两个来源却只有一半可写：用户能关掉技能，却没法把自带 `disable-model-invocation: true` 的技能打开，只能自己去改文件。

而且这两套机制本来就不是一个意思：`disable-model-invocation: true` 说的是**不进系统提示词、仍可 `/skill:name` 手动调用**；`disabled_skills` 说的是 `rpc-manager` 与 `/api/slash-commands` 把技能整个过滤掉。把一个两态的开关接到后者上，会让用户以为自己在管「模型能不能自己发现这个技能」，实际管的是「这技能还存不存在」。

## 决策

**只有两态，判据就是 frontmatter 的那个键。**

| 状态 | 判据 | 写入 |
| --- | --- | --- |
| 允许模型调用 | 无 `disable-model-invocation` | 删掉该键 |
| 仅手动调用 | `disable-model-invocation: true` | 写入 `true` |

`PATCH /api/skills` 收 `{ cwd, filePath, disableModelInvocation }`，把结果写回 SKILL.md，文件其余内容逐字不变（正文、其他键、CRLF），实现是 `lib/shared/skill-frontmatter.ts` 的 `setFrontmatterEntry`。写回的同时清掉 `disabled_skills[cwd]` 里的同名项，让 frontmatter 成为唯一写入源。

**`disabled_skills` 的读取路径保留。** `rpc-manager` 与 `/api/slash-commands` 继续按它过滤，老用户的既有禁用状态在升级后不会突然全部复活；界面上没有第三个档位去表达它，用户在技能面板里拨一次开关就把该项清掉。

**「被技能锁定」不再是状态。** 开关永远可点，锁死徽标与 409 一起下线；「手动调用」徽标表示当前状态（该技能只能 `/skill:name` 调用），悬停给出 frontmatter 的那句说明。

**列表行在「仅手动调用」时不显示开关**，只显示徽标：要打开模型调用，进详情页拨开关。行尾同时画一个关闭态开关和一个「手动调用」徽标会让这一行对同一件事说两遍。

**详情页展示 SKILL.md 的标准元信息**：name 与 description，取自 frontmatter（`GET /api/skills/detail` 返回 `meta`）。

## 考虑过的方案

- **三档：允许模型调用 / 仅手动调用 / 彻底停用（后者走 `disabled_skills`）。** 能力最全，但界面上要为一个布尔值发明两个控件，用户得先分清「仅手动」和「彻底停用」的差别；而「彻底停用」在技能面板里本来就没有明确的用户故事——不想让它出现的人可以直接删掉目录。
- **继续只写 `disabled_skills`，另加一个「解锁 frontmatter」按钮。** 两个写入目标意味着界面状态与文件状态可能在一次点击后分叉。
- **两档但把 `disable-model-invocation: true` 理解成停用。** 与 pi 的语义冲突：带这个键的技能仍然可以 `/skill:name` 调用，把它显示成「已停用」是在撒谎。

## 后果

- `PATCH` 会写用户磁盘上的技能文件，包括 `<cwd>/.pi/skills/` 里的项目技能。这是用户显式点击的直接后果，但意味着这个接口的权限边界等于「能写这些目录」。
- `setFrontmatterEntry` 对不认识的结构只做行级删除，可能带走该键下的续行——可接受，技能 frontmatter 的顶层键都是标量。
- `GET /api/skills` 的 `disableModelInvocation` 是 frontmatter 与 `disabled_skills` 的合并值；合并只为展示，UI 的开关动作永远以它为准。
- 开关仍是即时生效项，没有草稿与保存栏，ADR-0009 的分档不变。
