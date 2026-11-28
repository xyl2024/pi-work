# ADR-0076: H5 页面把「打不开」当成阻塞态，出口由纯函数推导

Date: 2026-11

## 状态

Accepted。细化 ADR-0073（可变绑定与冲突码）、ADR-0074（H5 外壳由能力面推导）。

## 背景

H5 页面的会话数据源把失败一律塞进 `SessionState.error`，而对话区对 `error` 的处理是顶掉整个视图，只显示一行原始错误码。于是访客看到的可能是 `session_in_use`、`queue_full` 这样的字符串，且没有出路：会话被管理员断开后仍在页面上打字、点开被别的页面占用的会话后卡在一行英文码上、活跃页面满额时一片空白。

这些状态的性质并不相同：有的是「这条路现在走不通，换一条」（会话被占用、会话已不存在、会话已结束），有的是「等一下再试」（页面满额、连接断了），有的是「只是这次没成，接着正常用」（排队满、确认已失效）。把它们塞进同一个 `error` 通道等于丢掉了「该给哪个出口」这个信息。

## 决策

- **阻塞态是数据源自己的一等状态，不借用 `error`**。`H5SessionSource` 暴露 `blockage()` / `notice()`：前者是挡住整个对话区的状态，后者是顶部一条可点掉的提示。`error` 只留给「这条会话本身坏了」的真错误。
- **出口由纯函数推导**，`lib/shared/h5-blockage.ts` 的 `h5BlockageOf({ended, bindError})` 返回 `{kind, exits}`，`exits` 是 `back_to_list` / `retry` 的数组；文案 `h5BlockageCopy` / `h5NoticeCopy` 也在这层。外壳只按 `exits` 画按钮，不判断这是哪种失败。测试断言的也正是「这个状态给哪个出口」。
- **会话已结束只给「返回列表」**，不给「新开一段对话」：结束是管理员的决定，页面不替他自动新建（ADR-0069 的会话列表是访客选路的唯一入口）。
- **超时与断连在客户端也发一次拒绝**。服务端 `InteractionGates` 有 60 秒截止时刻（按拒绝结算），事件的 SSE 一关就 `invalidatePermissions()`；客户端再补一次 `deny` 只是让「页面关掉」这件事即时生效，不代替服务端：`pagehide`、卸载、SSE `onerror` 都复用同一条 `denyPendingPermission`，确认卡片同时消失并留下一条 `connection_lost` 提示。
- **确认失效不静默**。`POST /api/h5/<slug>/permission` 回 `{resolved:false}`（闸门已被超时/断连/切换结算掉，或 404）时给 `permission_stale` 提示；切会话时若卡片还挂着，同样提示一次——卡片的消失必须有解释。
- **满额在页面登记处就拦住**。`registerH5Presence` 把 `503 {error:"busy"}` 读成登记失败，页面显示「同时打开的页面太多」加「重试」，而不是让后续请求各自超时。排队超（`429 queue_full`）只给一条提示，输入框照常可用。

## 后果

- H5 侧新增的失败态都在 `lib/shared/h5-blockage.ts` 里可枚举，加一种状态只改这一处与两条文案；外壳不认识错误码。
- 对话区的 `error` 全屏分支因此只服务真错误，桌面行为不变。
- `H5ChatAdapter.permission` 由 `void` 改为返回 `resolved`，老 H5 store 忽略该返回值，行为不变。
- 侧栏菜单按能力面过滤（`sessionActions`）：`canRenameSession` 为真、`canDeleteSession` 为假，所以 H5 侧栏只有「改名」。改名走 `POST /api/h5/<slug>/rename`（只改本 cwd、`web`/`h5` 来源、用户可见的会话名，校验与桌面 `PATCH /api/sessions/<id>` 一致），不碰登录墙后的 `/api/sessions/*`。
