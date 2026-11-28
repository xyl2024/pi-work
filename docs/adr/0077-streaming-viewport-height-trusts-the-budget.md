# ADR-0077: 流式视口高度以预算为真值，几何修正只在 transcript 溢出时生效

Date: 2026-11

## 状态

Accepted。**被 ADR-0080 取代**：「预算为真值 + 溢出时几何修正」两条公式与那条自我引用的择路条件已整体作废，流式视口高度改为只取它两侧剩下的可见空间。下面保留当时的问题描述与权衡，供追溯。

历史状态：Accepted。推翻 ADR 之外的两处隐含假设（见「背景」），`resolveStreamingViewportHeightFromGeometry` 的公式不变。

## 背景

流式视口（`[data-streaming-message-viewport]`）的高度有两条来源（`components/chat/chat-window/hooks/useStreamingViewportHeight.ts`）：

- **预算**：`resolveStreamingViewportHeight` 用 transcript 可见高度减去上下留白、最后一条用户消息块，得到「还剩多少地方」。
- **几何修正**：`resolveStreamingViewportHeightFromGeometry` 拿用户消息在内容里的位置反推视口高度，让视口底边与 transcript 底边贴合。

这两条都假设 DOM 已经布局、并且当前视口高度大体可信：

1. 标签页隐藏时（`components/app-shell/AppShell.tsx` 用 `display: none` 保留后台会话），`clientHeight` / `scrollHeight` / `offsetHeight` 全为 0，于是测量把高度打成 320px 下限。
2. transcript 没溢出时，`scrollHeight` 被浏览器钳在 `clientHeight`，几何公式的距离项恰好等于可见预算，修正变成恒等变换——它只能收缩，永远无法把被写小的值拉回来。

两者叠加：切走再切回正在流式的标签页，视口停在下限，长内容挤在 320px 的小窗里滚。

## 决策

- **没有布局就不测量**：`transcript.clientHeight === 0` 时 `measure` 直接返回，隐藏标签页不会改写高度状态。
- **预算为真值**：transcript 未溢出（`scrollHeight <= clientHeight`）时只用预算，几何修正不参与——此时用户消息下方的空间本来就是可用的全部空间，几何公式没有额外信息。
- **几何修正只管溢出**：只有 transcript 溢出且视口自身被约束（内容超出视口 box）时才走几何修正，它的职责就是「视口太大把内容顶出屏幕时收回来」。
- **不再把 `maxHeight` 抬到视口内容高度**：预算分支去掉旧的 `Math.max(budget, viewport.scrollHeight)`。内容比预算长时视口本来就该在预预算处滚动；抬到内容高度会让 transcript 溢出，进而与几何修正来回抖动。

## 后果

- 隐藏标签页转后台流式时高度保持原值，切回来即正确；不再出现「切 tab 后流式区域变小」。
- 回归测试 `tests/unit/streaming-viewport-visibility.test.ts` 用可控 ResizeObserver 与假尺寸驱动真 hook，覆盖「隐藏期间不变小」与「回合开始时把 fallback 换成预算」两条。
- 纯函数 `resolveStreamingViewportHeight` / `resolveStreamingViewportHeightFromGeometry` 与其既有测试不变。
