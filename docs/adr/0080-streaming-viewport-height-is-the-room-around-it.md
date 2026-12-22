# ADR-0080: 流式视口高度只取它周围剩下的可见空间

Date: 2026-12

## 状态

Accepted。**被 ADR-0188 取代**：限高流式视口整套作废，流式内容直接在 transcript 里平铺。下面保留当时的问题描述与权衡，供追溯。

取代 ADR-0077 的「预算为真值 + 溢出时几何修正」两条公式与择路条件。「没有 `min-height`」一条已被 ADR-0104 修订：视口现在留一块地板。

## 背景

ADR-0077 留下了两条算高度的公式（预算 `resolveStreamingViewportHeight`、几何修正 `resolveStreamingViewportHeightFromGeometry`），靠三个当场测出来的量择路：transcript 是否溢出、视口自身是否溢出。

这三个量里的后两个都由视口高度本身决定，于是择路条件自我引用：视口变高会改变「视口是否溢出」，进而改变下一次测量选哪条公式。两条公式对同一屏给出的值最多差出一个用户消息块（100px 上下），流式内容高度穿过这段差距时，高度在两值之间逐帧翻转——现象是流式区域持续抽搐，内容再长到超出较大的那个值后自己停下。回归测试 `tests/unit/streaming-viewport-visibility.test.ts` 的「does not chase the streaming content」锁的就是这个。

根因不是哪条公式算错，而是「视口高度」被当成了自己的输入。

## 决策

**高度只由视口两侧的实测几何决定，输入里没有任何会被高度影响的量。**

- `leadingSpaceHeight`：视口顶部减去最后一条用户消息顶部。它等于用户消息块加它和视口之间的间距，用来兑现「刚发出的用户消息整块可见」——视口再长，也不能把用户消息挤出可见区域。
- `tailSpaceHeight`：transcript 的 `padding-bottom`、视口自己的 `margin-bottom`，以及视口之后所有兄弟元素的高度与上下外边距。
- 公式 `resolveStreamingViewportHeight` 是 `transcript.clientHeight - leading - tail`，上限由 `streamingViewportCeiling` 给出（窗口 65% / 720px）。
- 用户消息之上的历史不参与：滚动到底时它本来就被卷走，`leading` 用两个 `getBoundingClientRect().top` 之差，滚多少都不变。
- 没有 `min-height`：空间不够时视口自己让位，绝不靠压低高度去换一块「至少 320px」但把用户消息顶出屏幕的区域。（已由 ADR-0104 修订：视口保留 `max(200px, 窗口 30%)` 的地板，溢出交给 transcript 滚动。）
- ResizeObserver 观察 transcript、最后一条用户消息、视口以及视口之后的兄弟，因为这些是唯一会改变这两侧空间的元素。

## 后果

- 流式内容增长时 `max-height` 恒定，高度只随窗口、用户消息、面板、标签页显隐变化，抖动在结构上不可能出现。
- 内容填满可见空间后视口内部滚动，transcript 同时滚到底部，用户消息恰好贴在可见区域顶部。
- 极端布局（窗口很矮、用户消息比一屏还高、视口下方还有大面板）下视口会缩到 0：此时可见区域已经不够放用户消息，优先保住用户的输入。这是刻意的取舍，不是遗漏。（已由 ADR-0104 修订：视口不再缩到 0。）
- 底部状态浮层（`STREAMING_STATUS_ROW_HEIGHT_PX`）不再单独预留：`padding-bottom` 加视口外边距已经足够让浮层不压到视口内容。`STREAMING_TRANSCRIPT_PADDING_*`、`STREAMING_USER_MESSAGE_GAP_PX`、`STREAMING_VIEWPORT_TRAILING_SPACE_PX` 一并删除。
- 视口之后新增的内容流元素必须留在视口之后，否则它的高度不会被扣掉；这条约束至今有效。

## 修订 2026-12

上文最后一条曾以 `AskUserQuestionsPanel` 为位置约定的例子与它自己的锚地。提问不再是挂在 transcript 之下的面板，而是一张锚在工具调用位置的卡片（ADR-0100），因此它不再属于「视口之后的新增元素」，也不再需要为它扣高度。除此之外本文的决策与后果不变：高度仍只取两侧实测几何，输入里没有任何会被高度影响的量。
