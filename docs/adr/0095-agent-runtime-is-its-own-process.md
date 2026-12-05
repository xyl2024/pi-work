# ADR-0095: agent 运行时是一个独立进程，边界在会话运行时契约

Date: 2026-12

## 状态

Accepted（随 `.scratch/agent-host-process/spec.md` 的 D 阶段落地）。

## 背景

Pi Work 的服务端原本是一个进程：Next 的 HTTP 与 SSE、文件与 SQLite 读写、以及 **agent 运行时本身**（`createAgentSession`、工具装配、系统提示拼装、回合执行、子代理树、后台作业）全在同一个 `next-server` 里。实测驻留 404MB，其中约 147MB 是「只要进程活着就付」的地板价：pi SDK 在 `instrumentation` 的第一条导入链上就被拉进来（+89MB），`o200k_base` 编码表在第一次打开会话时加载且永不释放（+57MB），再加上每个打开过的会话 1–2MB 的运行时对象。A 阶段退掉了「白付的钱」（tokenizer 按需、V8 参数、真 dispose、SQLite page cache），但 SDK 与会话对象只要还在这个堆里就必须常驻。

于是有两种做法：把 agent 那半边做得更省，或者把它搬出去。省是省不掉的——`@earendil-works/pi-coding-agent` 是一个我们只调不改的 SDK，它的常驻成本由它的加载图决定；而「什么都不做时几乎不占内存」这件事，本质上要求进程能退出，进程不能退出是因为 HTTP 服务不能退出，两者只能分开。

## 决策

**agent 运行时整体搬进一个独立的 Node 进程（agent 宿主进程），唯一的进程边界是会话运行时契约。**

- **边界在契约，不在调用点。** `SessionRuntime`（`lib/shared/session-runtime.ts`）是唯一跨进程的面：`send` / 事件订阅 / 状态 / 销毁，加上闸门与工具选择的镜像。会话注册表、`openSessionForRuntime`、`startRpcSession` 的调用方、回合执行、子代理、开放通道、H5、调度器、自工具拿到的都还是这个接口，调用点一行不改。两个实现（进程内 / 跨进程）跑同一份契约用例表。
- **协议是纯类型模块。** `lib/shared/agent-host-protocol.ts`：四类帧（command / response / event / host_status）、行分隔 JSON、严格 `\n` 分帧、不按 U+2028/U+2029 断行。事件帧**直接就是**会话事件线协议（ADR-0007），不在中间翻译一次。宿主入口启动即接管 stdout，日志全部走 stderr。
- **一个宿主进程承载全部会话**，不是一会话一进程：空 Node 进程 43MB 的基线乘以 N 与目标相反。
- **归属判据（可执行的那一条）**：**需要一个活着的 `AgentSession` 才能工作的模块归宿主；只读文件、只读 SQLite、只发 HTTP 的模块留母进程。** 推论同样可执行：一个模块如果 import 了 pi SDK 或持有 `AgentSession` 引用，它属于宿主——所以「母进程不再能 import pi SDK」这条约束会把归属错误暴露在编译期（ticket 11 收口），而不是等运行时才发现自己在另一个进程里读空表。
- **数据归属**（见 spec §六，逐条由测试守）：SQLite 的 schema 迁移只由母进程在启动时执行（`lib/server/database-schema-startup.ts` claim，宿主入口 `declineSchemaOwnership()`，五个库全部经 `lib/server/schema-ownership.ts` 判一次，`tests/unit/database-schema-ownership.test.ts` 守）；会话 JSONL 由宿主写、母进程读；会话索引与改名/删除归母进程，自动起名与本会话工具选择归宿主，两边都写同一目录时走既有串行链或写后重读；审计写入在宿主、读取在母进程，读接口不假设读写同一个连接。
- **模式开关**：默认走宿主，`PI_WORK_AGENT_IN_PROCESS=1` 回到进程内实现。开关存在的理由是测试、回滚与单机极简部署，不是长期并列两套实现。

## Considered options

- **不拆，继续在单进程里省内存。** A 阶段已经把能省的白付开销省完（-30%），剩下的地板价由 SDK 的加载图决定，同一进程里没有第三条路。
- **用 pi 官方的 `--mode rpc` 子进程。** 评审过：它的能力边界卡在「自定义工具只能靠 extension 的 `registerTool`、每会话系统提示只能靠 `before_agent_start`、结构化多问题往返无法映射到扩展 UI、进程内 `globalThis.fetch` 补丁（LLM 审计）在子进程里母进程看不见」。用它意味着把服务端重写成 extension，工作量远大于自己写宿主入口。证据见 spec 的 Further Notes。
- **一会话一进程 / 子代理独立进程。** 每个进程一份 Node 基线，与「不干活时几乎不占」相反；会话级隔离留作将来的事。
- **把 `next-server` 换成更轻的 HTTP 层。** 换框架不解决 agent 常驻，只是把问题挪个位置。

## Consequences

- 冷启动第一次打开会话会慢一下（SDK 加载 + 进程拉起，秒级）；此后手感不变。宿主崩溃或被杀时表现为「这个会话的运行时丢了」，与整进程崩溃同级，不更差。
- 母进程不再持有活会话，因此所有「会话在跑吗」的判断分两处：宿主的活跃来源登记（爽约判定，ADR-0096）与母进程的本地镜像（`isAlive` / `isRunning` / `getContextUsage` 由事件帧维护，不允许同步 RPC）。唯一撞上「不能同步 RPC」的既有调用点是子代理上下文用量：本地有运行时就读它的本地镜像，没有就经查询通道（ADR-0094 的 `session_context_usage`）问一次宿主，两者都拿不到才回落会话文件的估值（`live: false`）。
- 只在宿主内存里的表（后台作业、子代理任务实时状态、会话运行时的实时明细）需要一条查询通道到母进程，见 ADR-0094。
- 宿主的退出与母进程的退出是两件事：空闲退出不能发生在仍有后台作业时（ADR-0096），服务退出**不杀**后台作业（ADR-0078），因此进程树收尾只在真正关服务时发生（ADR-0097）。
- 发布产物从此包含宿主构建产物（`.next/agent-host/host.mjs`）与重建它的脚本；`npm pack` 后在干净目录里验证过宿主能被拉起。构建顺序是 `next build` 之后再打包宿主，宿主入口与 pi SDK / better-sqlite3 / node-pty / ws / undici 保持 external（与 `serverExternalPackages` 同口径）。
- **母进程仍会在「第一次读会话」之后把 pi SDK 带进来，这是已知残留，不是遗漏。** 启动路径不含 SDK（`tests/unit/mother-process-sdk-guard.test.ts` 守 bootstrap 闭包与「`rpc-manager` 只被宿主入口静态引用」），但 `lib/server/sessions/reader.ts` 与 `lib/server/sessions/mutations.ts` 值导入 `SessionManager`，第一次读会话之后 SDK 的加载图就进驻母进程并常驻。实测：母进程空转 183MB（启动路径）、宿主空转 107–117MB、宿主一个活会话 164–170MB。改写成自研 JSONL 解析能切断这条链，但要复刻 pi 的会话语义（压缩上下文、树/leaf、条目投影），偏离风险大于本阶段收益，因此**本阶段不接受**。精确边界是「启动路径已不含 SDK；读会话之后才会有」——所以「不干活时几乎不占」以「不打开会话」为前提。
- **宿主不在时，会话文件的写入由母进程代做，这是有意例外。** `lib/server/sessions/mutations.ts` 的改名/删除先尝试经会话运行时（即宿主）落盘（`renameThroughRuntime`），宿主不在跑或拒绝时才由母进程直接改写 JSONL（`writeSessionInfoLine` 的 `SessionManager.appendSessionInfo` 分支）。取舍理由：spec §六 说「写入归宿主」，但用户点一次改名恰好碰上宿主已空闲退出的概率不低；若坚持只由宿主写，就得为一次改名拉起 100MB 的宿主，或者让改名直接失败。两条路径都走既有的串行链与写后重读，不各自缓存。
