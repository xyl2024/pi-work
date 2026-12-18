# ADR-0175: 时间线里的「记录」用可折叠行，可折叠行的几何只有一处定义

Date: 2026-12

## 状态

Accepted。位置与展开内容由 ADR-0179 修订（记录进回合过程项、展开看注入全文）。相关：`components/chat/message-view/CollapsibleRow.tsx`、`components/chat/DividerShell.tsx`。

## 背景

时间线上的插入物有两种含义：压缩摘要条与模型 / 推理强度变更条说的是「以上是一组」，是分隔线；系统提示词更新说的是「此刻发生了一次事件，模型被告知的东西变了」，是一次记录。前一种用横贯整行的虚线加居中文字读得通，后一种照着它画，读起来像分组而不是一条可以展开的记录，与旁边的思考块、工具调用行也不同族。

同时，「行」的几何（`display: flex`、`align-items: center`、`gap: 7px`、`padding: 4px 8px`、12px 字号）此前写死在 `blocks.tsx` 的 `TOOL_ROW_STYLE` 里，chevron 的 SVG 与点击 / 键盘 / 折叠高度三段逻辑在思考块与工具调用块里各抄一份。再加一个同族块，就是第三份。

## 决策

**按读法分流，不按位置分流。** 分隔条形态归「以上是一组」的分组线（`DividerShell`，当前消费者只有压缩摘要条）；记录形态归可折叠行。系统提示词更新是记录，所以它用可折叠行，站在消息列里而不是居中横贯。

**行几何、chevron、折叠交互收进 `CollapsibleRow`。** 思考块、工具调用行、系统提示词更新块都从这一处取行样式与交互（点行或 Enter / Space 切换、`aria-expanded`、`useCollapseHeight` 高度过渡、行内按钮与文本选择的点击豁免、`.tool-row` 类名——`ToolCallSummary` 按这个类名找行来量可用宽度）。想改行高或内边距，改这一处；三处不会再有漂移。

**展开区与段列表缩进的共用类是 `.collapsible-row-panel`**（`app/globals.css`，与 `.thinking-expanded` 同一条规则），左内边距 28px 就是「行内边距 8 + 图标 13 + 间距 7」，即展开内容与行标题对齐。

**折叠态摘要必须自证。** 首条列段数（「全部 N 段」），变更条列变更段名（过长交给既有省略做法）。摘要不依赖悬停才读得出——悬停只是补充全文。

**记录进消息流，但不是 assistant 消息。** 系统提示词更新块占消息序列里的一个位置：同列宽、同左边界、同 8/16 间距节奏，流式轮里进 `streamingRendered` 并带 `streaming-message-item` 包装。轮内记录按锚点落在该轮过程项的位置上，但不进 `ProcessDetailsGroup`——过程折叠只收过程消息，记录始终可见。它仍只是记录块：不引入 provider/model meta 行、动作行、turn summary 或搜索高亮。锚点分流由 `lib/shared/chat-timeline.ts` 的纯函数给出：`partitionTimelineDividers`（同锚点结构性分隔条在前、记录在后）、`systemPromptRecordsByVisible`（锚点可见索引 → 记录）与 `systemPromptRecordsInSessionRange`（把轮内记录从过程消息区间取出）。

## 后果

- 新增一种时间线记录块时不该再写一份行样式，也不该回头用 `DividerShell`：那是分组线，入口在 `components/chat/DividerShell.tsx`，只需 `icon` / `title` / `note` / 展开内容。
- `CollapsibleRow` 的 `style` 只留外层容器的外边距（工具行用 `1px 0`，时间线记录块用 `spacing` 传来的 8 或 16），行本身的几何不接受逐块覆盖。
- 记录块与消息项同层但不等同于消息项：不要给它补消息的 meta、动作、摘要或搜索高亮，也不要把轮内记录塞回过程折叠里。
- 已经有一个 `DividerShell` 之外的风格相近物（`ChangeDivider` 自己画虚线）：它仍归分组线，不动。
