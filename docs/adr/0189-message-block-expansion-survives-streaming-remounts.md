# ADR-0189: 消息块的展开态按稳定身份记忆，不随流式重挂载复位

Date: 2026-12

## 状态

Accepted。

## 背景

ADR-0188 把流式内容平铺回 transcript 后，同一段内容在流式与完成两种状态下仍会换位置：

- 正在流式的助手消息住在 `StreamingBubble`，`message_end` 后作为正式消息落进 `messages`，由 `streamingRendered` 的 `MessageView` 重挂载一次。
- 进行中的回合里，最新一条助手消息先按最终回答（`keySuffix: "answer"`）渲染；下一条消息落地后它退回过程项（`keySuffix: "process"`），React key 变化又重挂载一次。

工具调用行、思考块、工具输出折叠与重试行原本各自用 `useState` 存展开态，重挂载即回到默认值 —— 用户展开一个工具调用去看参数或输出，流式继续走一下就自己合上，和贴底跟随的观感纠缠在一起。

## 决定

- **展开态提升到 transcript 作用域的展开记忆**：`components/chat/message-view/expansion-state.tsx` 提供 `ExpansionMemoryProvider` / `ExpansionScope` / `useExpansionState`。块仍可本地开关，但开关结果按稳定身份记进一张 Map；重新挂载时先读 Map，有记录就不看默认值。
- **身份只取跨渲染稳定的东西**：工具调用块用 `toolCallId`；思考块用「助手消息时间戳 + 块下标」（pi 在流式开始时给消息打时间戳并沿用到落盘消息）；顶层记录块用自身的持久 id（系统提示词批次 `batch.id`、重试 `entryId`、压缩 `entryId`）。拿不到稳定身份时退回原来的 local state。
- **同一件事只有一个入口**：展开记忆并入 `CollapseNonceProvider`，随 `currentSessionId` 变化或「全部折叠」清零；会话切换与收起全部都能把残留展开态带走。没有 provider 的渲染路径（分支查看器、单测直接渲染 `BlockView`）保持原有行为。
- **嵌套折叠共享外层身份**：工具输出预览（`CollapsibleToolOutput`）在外层工具调用作用域下再取自己的 `output` 键，外层重挂载恢复展开时，内层展开态也一起保住。

## Considered options

- **让流式消息与落盘消息共享同一个 React 树位置和 key**：跨 `StreamingBubble` 独立订阅与 `messages` 列表两个渲染路径搬组件，还要改进行中回合的 answer/process key 规则；跨父节点移动本来就无法避免重挂载，覆盖面也盖不住轮末收进 `ProcessDetailsGroup`。
- **把展开态存进 URL / localStorage**：跨会话、跨刷新持久化超出需求，还会多出一套清理与版本兼容。

## 后果

- 流式更新、消息落地、answer→process 换位、轮末分组都不再改变用户手动展开/收起的结果；「全部折叠」和切换会话仍把展开态清回默认。
- 流式贴底跟随只负责滚动，和块折叠状态解耦。
- `tests/unit/transcript-expansion-stability.test.ts` 用真实 `ChatWindow` + 假会话源压住两条重挂载路径：流式消息落地、下一条消息落地导致过程项换位，展开的工具调用都必须保持展开。
