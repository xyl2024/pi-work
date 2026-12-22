# ADR-0104: 流式视口留一块地板，装不下就交给 transcript 滚动

Date: 2026-12

## 状态

Accepted。**被 ADR-0188 取代**：限高流式视口整套作废，地板也随之不存在；「用户自己那条消息变高就暂停跟随」这条交互规则保留，判据换成 `useTranscriptGrowthFollow` 的采样。

修订 ADR-0080 的「没有 `min-height`」与「视口会缩到 0」两条。

## 背景

ADR-0080 让视口高度只取两侧实测几何剩下的房间，并且刻意不留地板：空间不够时视口自己消失，优先保住用户的输入。

这个取舍在两种常见操作下把视口压成 0：

- 用户展开自己那条很长的用户消息。`leadingSpaceHeight` 从折叠的 240 涨到上千，房间直接变成负数。
- 撑开终端面板。transcript 的 `clientHeight` 被吃掉，而终端的钳制上限只保证 chat 区块 ≥ `minChatHeight`（240），240 连「折叠的用户消息 + 输入区 + 底部留白」都放不下。

两种情况下用户都还在等这一轮的输出，屏幕上看却像 agent 停了。

## 决策

**视口有地板 `streamingViewportFloor(windowHeight)`，取 `max(200px, 窗口 30%)`，并夹在 ceiling 与 `transcript.clientHeight` 之内。**

- `resolveStreamingViewportHeight` 变成 `max(min(room, ceiling), floor)`：房间还宽裕时行为与 ADR-0080 完全一致，只有房间掉到地板以下才换成地板。
- 房间不够时视口照样拿地板，`transcript` 内容整体溢出、自己滚动。overflow 由外层的滚动容器承担，而不是由视口把高度让到 0 来承担。
- 地板不破坏 ADR-0080 的防抖性质：所有输入仍然是两侧实测几何与窗口尺寸，`room` 不依赖视口高度本身，加夹取不会重新引入自我引用。`tests/unit/streaming-viewport-visibility.test.ts` 的「does not chase the streaming content」仍然锁着这一点。
- `max-height` 只是上限，流式内容少于地板时视口高度仍等于内容高度，地板不会凭空占一块空白。
- **视口因地板而变高时不跟随滚动**：`useStreamingViewportHeight` 记下上次测量到的 `leadingSpaceHeight`，`didUserMessageGrow()` 用实时几何与它比较。ChatWindow 在视口增高回调里若读到用户消息刚变高，就暂停 scroll follow，而不是把 transcript 滚到底——用户刚点了展开，要读的是那条消息，不是被拽去看底部。暂停会在用户自己滚回底部时解除（`decideScrollFollowOnScroll` 的既有规则）。

## Considered options

- **只给用户消息的展开态限高（`max-height: min(65vh, 560px)` + 内部滚动）**：治得了展开，治不了终端，而且「展开长消息读全文」会变成双层滚动条。
- **把 transcript 拆成「历史区（flex: 1 可滚）+ 流式视口（最少 240）」两个纵向滚动区**：语义最干净，视口不再和用户消息抢同一份剩余空间。但 `useTextSelection`、跳转、搜索、scroll follow 全都挂在单一 `scrollContainerRef` 上，改动面远大于收益。
- **提高 `minChatHeight`**：它被 `ShellLayout` 的 `card()` 用在所有 region 上，不是 chat 的专属预算，抬高会连带改变终端和主视图的最小高度。
- **视口为 0 时只挂一条「流式输出进行中」的提示**：用户要的是看得见内容，不是被通知内容存在。

## Consequences

- 极端布局下 transcript 会溢出：展开的长用户消息把视口推到可见区下方，用户要看到流式内容需要往下滚。这是把「看不见内容」换成「需要滚一下」的取舍。
- 视口地板不超过 `transcript.clientHeight`，所以矮到只有一百多像素的聊天区里视口也不会比整个可见区更高。
- `tests/unit/streaming-viewport-height.test.ts` 里宣称「视口会为保住用户消息让到 24px / 0」的两条用例按新决策改写为地板用例。
- 终端高度钳制（`terminalMaxHeight`）不变：终端仍可能吃掉大部分聊天区，但现在由地板兜住，流式内容不会整个消失。
