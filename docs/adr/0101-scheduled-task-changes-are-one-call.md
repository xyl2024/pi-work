# ADR-0101: 定时任务的对话写入口是一次调用，不再有提案与提交

Date: 2026-12

## 状态

Accepted。取代 ADR-0084。

## 背景

ADR-0084 让对话改定时任务必须两步：`propose_scheduled_task_change` 产票、用户回一句、`commit_scheduled_task_change` 才落库。它的理由成立——模型可以把一条持续吃 token、能写文件的配置写进数据库而用户不知情——但代价是每次改动都变成三段对话：

- 模型要先 `get_scheduled_task_options` 问一遍能选什么（模型、时区、工具、档位、通知渠道全塞在一份文本里），否则选不出合法的取值。
- 提案返回后模型要逐行转述摘要，等用户回话。
- 票据只对「紧接着的那一条用户回复」有效，用户多插一句话就得重提。

用起来像在走审批流程，而用户真正想要的往往是「把那个任务的模型换成 X」这种一句话的事。ADR-0084 自己也承认两条它挡不住的路径：接到否决的同一回合里直接提交、以及提案之后立刻原样重提。机制能保证的只是「有过一条用户消息」，不是「用户同意」，而真实的护栏其实是界面上的任务列表和模型的提示词。

## 决策

**工具面只有一个写入口 `change_scheduled_task`，调用即落库。** `kind` 覆盖 `create` / `update` / `delete` / `run_now` / `set_enabled`；其余字段就是任务的整份配置面：`name`、`cron`、`cwd`、`prompt`、`provider` / `modelId`、`thinkingLevel`、`toolNames`、`permissionMode`（含 `full_access`）、`maxLifetimeMs`、`timezone`、`enabled`、`notification`、以及 `clearFields`。页面上能配的每一项，对话里都能配；没有一项因为「危险」而在工具面缺席。

**提案机制整体删除，不是只从工具面隐藏。** `lib/server/scheduler/proposals.ts` 连同票据、TTL、payload 指纹、用户回合计数、`proposal_*` 错误码一起去掉，换成 `lib/server/scheduler/changes.ts`：一次规范化、一次 cwd 允许根校验、一次同名冲突检查、一次落库，返回服务端生成的摘要。写路径仍然只有一条——表单与对话都走能力层同一组 `createTask` / `updateTask` / `deleteTask` / `runNow` / `setEnabled`，`source` 继续区分 `ui` 与 `agent:<sessionId>`，但它仍然只是追溯用的标注，不是权限闸。

**`update` 现在可以直接改 `enabled`。** 「改配置顺带暂停」不必拆成两次调用；`set_enabled` 保留给「只改启停」这一句话，`enabled` 仍然是它的必填项。

**摘要照旧由服务端生成。** 落库之后返回的摘要逐项写出改动、下次运行时间与哪些项按默认值落库，`full_access` 依然是一句完整的话。区别只在于它现在描述的是**已经发生**的事，模型要做的是转述结果，而不是拿摘要去换一句同意。

**查询面拆成三个只读能力。** 原来那份 `get_scheduled_task_options` 把模型、时区、允许目录、默认工具集、通知渠道和可选的工具清单塞进一份文本，且默认带一次 agent 会话探针。现在：

- `list_models`：可选模型（`provider/modelId` + 显示名）、默认模型、每个模型支持的 `thinkingLevel`。
- `list_workspaces`：允许的工作目录、每个目录的默认工具集、哪个是服务端 cwd。
- `list_tools`：某个目录下的工具名清单（唯一会起探针会话的那个，因此单独成一个能力，按需调用）。

时区与权限档位不再单列：它们是稳定枚举，直接写在 `change_scheduled_task` 的参数描述里；通知渠道由 `list_channels` 负责，那里本来就有真实的渠道 id 与收件人。

## 考虑过的方案

- **保留提案，只把两步合成一步（propose 内部自动 commit）。** 用户回合校验就没有对象了：要么把它删掉（等于现在的方案），要么用「本回合有用户消息」这种恒真条件，机制变成一个空洞的仪式。
- **保留提案，只放宽到「最多两条用户消息」。** 治标：用户插一句话仍然要重提，而真正要拦的场景（模型自作主张）一条都不会被拦住。
- **直接在工具面禁止 `full_access`，只允许界面开。** 任务列表与运行记录是可见的，任务配置在 `get_scheduled_task` 里也能读到完整权限那一行；把它从对话里拿掉，只会让「帮我建个每小时跑一次、不用问我的任务」变成模型让用户自己去点表单。危险的不是配置这个档位，而是一条任务在用户不知情时被创建——这一条改由摘要转述与界面可见性承担，见「后果」。
- **摘要也不返回，只回一个 `ok`。** 那样模型就没有可转述的事实，用户只能靠界面发现任务变了。
- **继续保留 `get_scheduled_task_options` 作为聚合查询。** 它一次返回的东西太多，而模型为选一个模型 id 就要付出读整份文本的成本；拆成三个能力后每个都有明确的问题对应。

## 后果

- 一次调用就能落库，包括带 `full_access` 的任务。这是有意买下的代价：`promptGuidelines` 要求模型在摘要里出现 `full_access` 时必须原样复述那一行，而任务列表、任务详情与运行记录都是用户能自己核对的界面。机制层不再提供「用户必须先回一句话」的硬保险。
- `SCHEDULER_ERROR_CODES` 收缩到 `validation` / `not_found` / `name_exists`。HTTP 错误映射随之变短，`proposal_*` 系列错误码从对外枚举里消失。
- 能力层不再需要认识 pi 的会话轮次：`PiWorkCallTurn` 只剩 `sessionId`，`applyChange` 是一个返回 `Promise` 的普通方法，会话只在写 `source` 时被读一次。
- 能力条数从十一条涨到十二条，`pi_work_call` 的清单行自然变长；把三条摘要压短之后工具描述是 888 字符，仍然守在 ADR-0093 的 900 字符上限之内（`tests/unit/platform-capabilities.test.ts` 断言这条上限）。再往清单里塞能力时，得先想清楚删哪一条。
- 工具参数面是所有配置项的唯一清单。将来给任务加一项配置，只需在 `change_scheduled_task` 的参数、`changes.ts` 的规范化与摘要、以及对应的 `list_*` 查询里各加一处。
