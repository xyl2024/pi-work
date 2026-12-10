# ADR-0142: 界面上的消息入口只叫「微信连接」，不再有「外部频道」

Date: 2026-12

## 背景

这个功能此前在界面上有两个名字：侧栏导航项叫「外部频道」，列表页标题、状态栏与命令面板叫「频道」。它只支持微信一种账号绑定，没有任何第二种 IM 通道，「外部」既没有对立面，也没说清它是什么——用户读到的两个词都指同一件事，其中一个还暗示存在「内部频道」。

## 决定

**界面上只有一个名字：微信连接（WeChat connection）。** 导航项、列表页标题、状态栏计数、命令面板、空态、删除确认与错误提示统一用它；`External channels` 与「外部频道」两条文案整条删掉，不做别名。图标换成微信的对话气泡，主视图图标与列表空态都用它。

**代码、类型、接口与磁盘布局继续叫 `Channel`。** `channels.*` 文案键、`MainViewKind` 的 `channels`、`app/api/channels/*` 路由、`~/.pi-work/channels` 与 `channels` / `channel_messages` 两张表都不动。改名要连带迁移用户数据，而那正是最不该在改文案时碰的东西。

**词汇表换成「微信连接」这套词。** `GLOSSARY.md` 的「频道」条目改名为「微信连接」，「频道执行配置」「频道工作目录」「频道冷启动」「频道重置」跟着改名，跨条目引用一并更新，并在 `_Avoid_` 里明确禁掉「频道」「外部频道」「IM 频道」三种说法。执行配置类的后缀仍写作 `Channel execution config`、`Channel cwd`，因为代码里就是 `channel`。

## Considered Options

- **只改侧栏那一项**：面板标题、状态栏、空态继续写「频道」，同一个东西两个名字的问题原样留着。
- **连 `Channel` 一起改名成 `WeChatConnection`**：`~/.pi-work/channels`、SQLite 表与对外接口都是 `channel`，改成 `wechat` 得同时迁移磁盘与数据库，收益只有符号名更贴合文案。
- **保留「外部频道」当英文 `External channels` 的直译**：英文里也没有第二种通道，「External」同样没有信息量。

## Consequences

- 新文案在 `lib/shared/i18n-dict/channels.ts` 与 `en.ts` 里成对维护；主视图的 `labelKey` 是 `WeChat connections`，命令面板的入口是 `Open WeChat connections`，两者的关键词里保留 `channels` / `channel`，方便按代码里的名字搜到。
- 微信图标是 `components/ui/icons/primitives.tsx` 的 `WeChatIcon`（填充式，`viewBox` 35×35），注册键 `wechat`；`GlobeIcon` 只剩「开放管理」在用。
- 通知投递侧的「通知渠道」是另一个概念，文案不动：它说的是「把这轮结果发到哪」，不是账号绑定。
