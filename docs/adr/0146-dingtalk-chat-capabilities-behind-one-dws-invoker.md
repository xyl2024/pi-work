# ADR-0146: 钉钉聊天能力按「写 / 找目标 / 读」划分，全部经一个 `dws` 调用器

Date: 2026-12

## 背景

钉钉连接一期要给 agent 三个只增不减的平台能力：发消息、找目标、读消息。手边的 `dws` 是钉钉官方 CLI，聊天域有 41 条命令（`chat message send`、`chat search`、`chat group members`、`chat message list-mentions`……），另有 `contact user search`、`contact +org` 这类跨域查询，以及 `+dm`、`+chat-search`、`+at-me` 这类 shortcut。

三个产品问题要先定下来，否则后面每加一条命令都要重新讨论一次：

1. 能力是按 `dws` 的命令一一映射，还是按用户意图归并？
2. 参数是静态声明，还是每次调用前先跑 `dws schema` 校验一遍？
3. 能力实现怎么调 `dws`——经 bash 工具、自己 spawn，还是别的？

第 3 个问题有一个隐藏的硬约束：bash 沙箱的可写根只有工作目录与临时目录，而 `dws` 的凭据在 `~/.dws` 与 `~/.local/share/dws-cli`，都在只读区。用 bash 跑 `dws` 一旦碰上令牌刷新就会失败，而且失败得莫名其妙。

## 决定

**能力按「写 / 找目标 / 读」划分，不按 `dws` 的命令面一一映射。** 三个能力是 `send_dingtalk_message`、`find_dingtalk_target`、`read_dingtalk_messages`。一个能力背后可以拼多条 `dws` 命令（`find_dingtalk_target` 的 `conversation` 就同时读 `chat conversation-info` 与 `chat group members`），也可以只拼一条。模型看到的是意图，不是 CLI 的命令树。

**参数静态声明，不做每次调用前的 `dws schema` 二次校验。** 三个能力的表面积很小，flag 稳定；`dws` 自己报的参数错误（`unknown flag`、`category: validation`，退出码 3）原样透给模型，比 Pi Work 再猜一层准确。代价写在「后果」里。

**能力在服务端进程内 spawn `dws`，不经 bash 工具。** 所有调用经 `lib/server/dingtalk/dws.ts` 的 `DingTalkDwsRunner`：给定 argv，返回退出码、stdout、stderr、`notFound`。子进程环境走 `sanitizeChildEnv`，保住 HOME 与 PATH，凭据目录因此可写。

**命令拼装与 JSON 归一化落在 `lib/server/self-tools/dingtalk-actions.ts`。** argv 是外部契约，拼装函数单独导出、可测；归一化只认 `-f json` 的输出，字段名宽容（`userId`/`orgUserId`、`title`/`name`/`conversationName`）。

**错误原文透传，不包装成「操作失败」。** `dws` 非零退出码时，返回给模型的文本带退出码、完整命令行、stdout 与 stderr 原文，`details.dws` 里也留一份；`-f json` 解析失败时同样带原文。唯一被 Pi Work 自己说的是「没装 dws」「没登录」「会话没开钉钉能力」，因为它们指向的下一步动作 Pi Work 知道而 `dws` 不知道。

## 考虑过的选项

- **一个能力一条 `dws` 命令**：41 条 chat 命令会变成 41 个能力，检索面直接淹没；模型还要自己判断「查群成员」该走 `chat group members` 还是 shortcut。
- **只给 bash + 一份 skill 文档**：正是这条让 agent 只能瞎猜 flag。而且沙箱挡住令牌刷新，一条命令成功与否取决于运气。
- **每次调用前跑 `dws schema <path> --compact` 校验参数**：多一次进程、多一份 token，而且 schema 与真实 flag 漂移时仍然要报错——不如直接让 `dws` 报。
- **把 `dws` 包成一个常驻 MCP server 再连**：多一层进程生命周期与协议适配；一期只有三个只读/单写能力，收益不值这个成本。

## 后果

- 注册表只加三条注册表项，分发层不出现具体能力名（延续 ADR-0093）。`PlatformCapabilityContext` 多一个 `dingtalk: DingtalkActionDeps` 注入点，`runPiWorkCall` 多一个默认参数；测试注入假 `runDws`，不 spawn 真实进程。
- 三个能力共用一批 guidelines（只用能力不用 bash、不支持的能力明说不支持、多候选摆给用户选、没开能力就直说）。共用的是同一个常量，不是各抄一份。这条由 `tests/unit/platform-capabilities.test.ts` 守住：共用纪律只能来自显式导出的共用集合（`PLATFORM_SHARED_GUIDELINES`、`DINGTALK_SHARED_GUIDELINES`），集合里的每一条都必须真的被两个以上能力引用，其余每条纪律只许属于一个能力。往集合里加一条等于新增一处真实共用，不给「白名单」。
- `dws` 改了 flag，能力会开始报 validation 错误并把 `dws` 的原话交给模型；同时要改的是 argv 拼装函数与对应测试，不是 schema 自省逻辑。
- 能力名与 `dws` 命令的对应关系是一张要长期维护的映射表，下表以代码为准（`lib/server/self-tools/dingtalk-actions.ts`、`dingtalk-read-actions.ts`），`<…>` 是调用参数，`[…]` 是条件出现的 flag：

| 能力（参数） | 完整 argv |
|---|---|
| `find_dingtalk_target`（`target: "person"`） | `dws contact user search --query <query> -f json` |
| `find_dingtalk_target`（`target: "group"`） | `dws chat search --query <query> --limit <n> -f json` |
| `find_dingtalk_target`（`target: "conversation"`） | 群名先 `dws chat search --query <query> --limit <n> -f json` 解析成 `openConversationId`，再 `dws chat conversation-info --conversation-id <cid> -f json` + `dws chat group members --id <cid> [--cursor <c>] -f json` |
| `read_dingtalk_messages`（`read: "identity"`） | `dws contact user get-self -f json` |
| `read_dingtalk_messages`（`read: "mentions"`） | `dws chat message list-mentions [--start <since>] [--end <until>] --limit <n> [--cursor <c>] -f json` |
| `read_dingtalk_messages`（`read: "unread"`） | `dws chat message list-unread-conversations --count <n> -f json` |
| `read_dingtalk_messages`（`read: "history"`） | 群名先 `dws chat search --query <query> --limit <n> -f json`；再 `dws chat message list --conversation-id <cid> [--time <boundary>] --direction <newer\|older> --limit <n> -f json`，`boundary` 取 `cursor` → `until` → `since`，给了 `since` 就是 `newer`、否则 `older` |
| `read_dingtalk_messages`（`read: "search"`） | `dws chat message search --query <query> [--start <since>] [--end <until>] --limit <n> [--cursor <c>] -f json` |
| `read_dingtalk_messages`（`read: "members"`） | 群名先 `dws chat search --query <query> --limit <n> -f json`；再 `dws chat conversation-info --conversation-id <cid> -f json` + `dws chat group members --id <cid> [--cursor <c>] -f json` |
| `send_dingtalk_message` | 收件人先解析（姓名 → `dws contact user search --query <query> -f json`，群名 → `dws chat search --query <query> --limit <n> -f json`，id 直接用）；再 `dws chat +messages-send --as user (--chat-id <openConversationId> \| --open-dingtalk-id <id> \| --user <userId>) (--markdown - \| --text -) --body-stdin --yes -f json`，正文经 stdin 交给 `--body-stdin` |

- 读取方式的参数形状也是表驱动的：`READ_SPECS` 一条一种读法，写清 `target` 是「禁 / 必填 / 随便」、时间范围是「禁 / 随便 / 只收一个边界」、要不要 `cursor`，以及对应执行函数；未知读法在进表之前就被 `DINGTALK_READ_MODES` 挡成 `validation` 错误，不会静默落进某一种读法。加一种读法只加一条表项。
- **登录有一个 Pi Work 做不了的前置条件：企业管理员必须先在钉钉开放平台开启「CLI 访问管理」**，否则设备流授权后会被拒。这条落成「钉钉连接」主视图未登录态与读不出来态各一句 `dingtalk.cliAccess`（中英成对，见 `lib/shared/i18n-dict/dingtalk.ts`），不为此新建用户文档目录。
- 「只用能力、不用 bash」只能靠 guidelines 约束：agent 用 bash 跑 `dws` 是允许的（读 keychain 不受沙箱拦），一期接受这个状态。
