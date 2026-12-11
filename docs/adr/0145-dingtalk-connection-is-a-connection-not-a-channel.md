# ADR-0145: 钉钉连接是一页登录态，不复用连接表与主从双栏，登录态归 dws 所有

Date: 2026-12

## 背景

Pi Work 现在只有一种「连接」：微信连接。ADR-0142 把它的界面名字收敛成「微信连接」，并写下「**界面上只有一个名字**」——在只有一种连接的时候，这句话等于「微信连接是消息入口的唯一名字」。

要加第二种连接（钉钉）时，这句话的边界就露出来了：它有第二种连接的位置，但只有一种连接的命名规则。同时，微信连接那套形状（`channels` / `channel_messages` 两张表、`MainViewMasterDetail` 主从双栏、执行配置五项、活动流、同步游标）是按「一条连接维护一条持续会话」长出来的，而钉钉一期只有登录态：

- 凭据由钉钉官方的 `dws` CLI 自己加密持有，Pi Work 不存、不回显，也不该复制一份 token。
- 主视图要显示的只有「未装 CLI / 未登录 / 已登录」，没有可列的对象，因此没有列表、没有执行配置、没有活动流。
- `dws` 的登录态本来就是一份 keychain 加一个 currentProfile，多组织靠**切换** profile，不是并存多条连接。

主视图里所有现存条目都是主从双栏语法。照语法硬造一个列表出来，会让「钉钉连接」变成一张永远只有一行的列表。

## 决定

**ADR-0142 的「界面上只有一个名字」修订为「每一种连接只有一个名字」。** 上位词是**连接**，下位各有一种连接自己的名字与图标：微信连接、钉钉连接。它们各占一个主视图，共用同一套主视图语法（ADR-0081），不共用同一套内容形状。

**钉钉连接一期只有登录态，不复用 `Channel` 表与 `MainViewMasterDetail`。** 主视图是一个单栏页面（照 `TokensPanel` 的 `MainViewContainer` + `MainViewHeader` + `MainViewState` 骨架）：第一句话说出当前是哪一态，未装时给一条可原样复制的安装命令，页面底部一句话写明「当前只会主动发送，钉钉里收到的消息不会自动回复」。没有列表、没有详情、没有动作组；等真有可列的东西（会话、目标、活动流）再加，而不是先占位。

**登录态归 `dws` 所有，Pi Work 不存凭据。** 三态（未装 / 未登录 / 已登录，加上「读不出来」）由 `dws auth status --readonly -f json` 的一份只读快照归一化而来，判据落在纯模块 `lib/shared/dingtalk-auth.ts` 里，直接喂 JSON 就能测。`reason` 非空时不算「未登录」，算「读不出来」，并把原始 stderr 与退出码一起带出来——`dws` 自己报的错误比 Pi Work 再包一层准确。

**探测与调用收在唯一的进程边界后面。** 所有 `dws` 调用都经 `lib/server/dingtalk/dws.ts` 的 `DingTalkDwsRunner`：给定 argv，返回 `{ exitCode, stdout, stderr, notFound }`。`notFound`（`ENOENT`）就是「这台机器没装 dws」的唯一判据。子进程环境走 `sanitizeChildEnv`，保住了 HOME 与 PATH——`dws` 的凭据在 `~/.dws` 与 `~/.local/share/dws-cli`，剥掉 HOME 会让它读不到自己的登录态。

**全局只有一条钉钉连接。** 不做「多条连接」的列表与主从双栏，多组织交给 `dws` 的 profile 切换（后续 ticket）。

## Considered Options

- **扩 `ChannelProvider`，让钉钉也进 `channels` 表与主从双栏**：表结构、执行配置、活动流、游标都是为「一条连接维护一条会话」设计的，钉钉一期没有会话可维护；把登录态塞进表还会让 Pi Work 成为凭据的第二个副本，而这正是 `dws` 自己解决掉的问题。
- **另起一个「账号」概念，复用一个新写的双栏**：一期只有一个对象，双栏的右列没有内容可放，形状会先于需求固化下来。
- **沿用 ADR-0142 的一句话版命名规则**：只能说「消息入口只叫微信连接」，钉钉进来后这句话要么被无视，要么被解释成「钉钉不算消息入口」，两种都不好。
- **Pi Work 自己保存 token 并代 `dws` 跑命令**：多一份需要轮换、需要加密、需要迁移的凭据，还和 `dws` 的 keychain 抢同一份状态。

## 后果

- `MainViewKind` 多一个 `dingtalk`，排在 `channels` 之后，`navPriority` 顺延；主视图注册表、图标映射、外壳挂载三处由类型检查强制补全，漏一处编译不过。
- 钉钉有自己的填充式图标 `DingTalkIcon`（注册键 `dingtalk`）。微信图标只服务微信连接，两者不互相复用。
- 文案在 `lib/shared/i18n-dict/dingtalk.ts` 与 `en.ts` 成对维护；主视图 `labelKey` 是 `DingTalk connections`（钉钉连接），命令面板入口是 `Open DingTalk connections`，关键词带 `dingtalk` / `ding` / `钉钉` / `连接`。
- 前端只有一层 `dingtalk-panel`（`createPanelViewStore` adapter，`loadPolicy: "on-open"`）：每次进页面重读一次状态，正好覆盖「刚装完 `dws` 回来」这条路径。
- 登录、profile 切换、登出现在都还不存在，但接口留着位置：三态模型与 `DingTalkDwsRunner` 已经是后续 ticket 唯一的依赖面。
- 未装态之外的三种态（未登录 / 已登录 / 读不出来）现在就实现，即使一期用不到其中的动作。先立三态模型，比事后往二态界面上缝第三种便宜。
- 「企业管理员必须先在钉钉开放平台开『CLI 访问管理』」是 Pi Work 做不了也绕不过去的前置条件，它写在文档里，不写在界面上——界面上说不出的东西才写。
