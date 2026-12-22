# ADR-0188: 流式内容留在 transcript 里平铺，不再套限高视口，也不藏滚动条

Date: 2026-12

## 状态

Accepted。取代 ADR-0080 与 ADR-0104：限高流式视口那一整套（高度公式、地板 / 上限、视口内部滚动与自带的上滚暂停）全部作废。

## 背景

流式期间本轮内容（过程项、系统提示词批次、重试行、正在长的回答）被套进一个 `max-height` 受控的独立滚动盒里：高度由「视口两侧剩下的可见空间」算出（ADR-0080 / ADR-0104），盒内自己贴底、自己判上滚、自己管滚动条拖拽，transcript 只负责在盒子变高时跟着滚。同时 transcript 的竖向滚动条在流式期间被 `data-streaming-hide-scroll` 隐藏，理由是「外层滚动条的跳动会干扰」。

代价是：同一轮内容在流式与完成两种状态下是两套布局 —— 高度、末尾元素的下边距、以及「哪一层在滚」都不同，轮末收起壳子时画面会重新排一次。而且回答长过视口上限后要在页面上同时出现两条竖向滚动条，其中一条还不是给用户滚这个页面的。

## 决定

- **流式期间不套壳**：`StreamingMessageViewport`、`useStreamingViewportHeight`、`lib/shared/streamingViewportHeight.ts` 与它们的测试一并删除，本轮内容直接落在 transcript 的内容容器里，与已完成的消息同一条渲染路径、同一个滚动容器。`streaming-message-item` 这个只为视口服务的位置标记，以及它在 `app/globals.css` 里去掉末尾下边距的规则，一起消失。
- **接受失去的保证**：ADR-0080 用限高换来的「流式期间最后一条用户消息整块可见」不再成立 —— 流式内容往上顶，用户消息会滚出可见区，靠贴底跟随看最新内容。
- **进行中的一轮内部一律 8px**：本轮的过程项、记录块、尾部节点与已落盘的回答都取 8px，轮与轮之间取 16px。已完成的轮里「最后一项取 16px」那条规则不能搬到进行中的轮：流式期间「最后一项」一直在变，新一项落下会把上一项的 16px 退回 8px，同一轮内部就会一会儿 8 一会儿 16。轮末内容收进 `ProcessDetailsGroup` 后，间距回到完成态那套。
- **贴底跟随换成观察 transcript 内容**：`useTranscriptGrowthFollow` 在 `liveTurnActive` 期间用 ResizeObserver 观察 transcript 的内容容器，量出高度增量后交给 `useScrollFollow.handleHeightIncrease`，复用 `decideScrollFollowOnGrowth` 的既有规则（距底不超过阈值才拽回底部，用户上滚过就不抢）。ADR-0104 的「用户自己那条消息变高就暂停跟随」保留，判据换成同一次采样里用户消息元素是否也变高。
- **隐藏期间不测量**：transcript 的 `clientHeight` 为 0（会话标签页隐藏）时这次采样直接跳过，切回来时第一次增长按整段增量跟随。
- **收尾留一段宽限**：回合结束后观察者再留 500ms（`TRANSCRIPT_GROWTH_SETTLE_GRACE_MS`）才断开，因为「刚落盘的回答」还会长出模型 meta 行与动作行，那一下增长不跟就会把用户留在离底部 65px 的地方。
- **滚动条一直可见**：删掉 transcript 上的 `data-streaming-hide-scroll` 与它的 CSS 规则，流式期间 transcript 就用 `data-scroll-wide` 那套滚动条。
- 浮层下方留白仍由 transcript 自己的 `padding-bottom` 与底部磨砂遮罩负责，视口那 16px 外边距随壳子一起消失。

## Considered options

- **保留壳子，只把滚动条还回来**：解决不了「两种状态两套布局」这个根因，轮末照样要重排一次。
- **扁平但只靠 React 每次流式快照变化时滚到底**：漏掉不经过快照的增长（过程项插入、批次块、重试行），而且会把用户上滚后的位置拽走，于是仍要回到 `decideScrollFollowOnGrowth` 这条既有规则上。
- **把 transcript 拆成历史区与流式区两个滚动区**：见 ADR-0104 的同一取舍，改动面远大于收益。

## 后果

- 流式与完成态共用一条渲染路径，轮末不再重排；代价是长回答期间用户看不到自己那条消息的开头。
- 极端布局（展开的长用户消息、撑开的终端面板）不再需要地板兜底：内容溢出就是 transcript 自己溢出，滚动由唯一的滚动容器承担。
- `tests/unit/transcript-growth-follow.test.ts` 用可控 ResizeObserver 驱动真 hook，锁住「内容变高报增量」「用户消息自己变高走暂停而不是跟随」「隐藏期间不测量」「收尾增长仍跟随、宽限期满后断开观察」。
- H5 复用同一个 `ChatWindow`，这套变化一并生效。
- ADR-0175 里「流式轮里进 `streamingRendered` 并带 `streaming-message-item` 包装」仍然成立的部分是 `streamingRendered` 这个尾部数组；包装那个 class 已不存在。
