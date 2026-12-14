# ADR-0169: 可视化卡片的参数按位置传，校验抓 `name = value`

Date: 2026-12

## 状态

Accepted。补强 ADR-0115 的「校验在工具执行时做一次真实解析」。

## 背景

一个会话里 agent 读到的签名是 `CardHeader(title: string, subtitle?: string)`，它照着写成了 `CardHeader(title = "GitHub Stars 总览", subtitle = "…")`。OpenUI Lang 只有位置参数，`name = value` 解析成三个位置参数（`Ref(name)`、一个空位、值本身），于是 `title` 落空、`subtitle` 落空、第三个值没人接；`OverviewCardBlock(items = […])` 因为必填参数缺失，整个组件被降级成 `Null` 丢掉。

结果是卡片画出来了，却是一个只有空标题栏的空壳：`render` 返回成功，用户没看到任何提示，界面上也没有「这张卡片有问题」的痕迹。

根因不在渲染器，在 `validatePiWorkUiProgram` 只查语法平衡与组件名，不查参数形态。真正做参数映射的 `mapCallArgs` 确实产生了 `excess-args` / `missing-required`，但那条通道只走前端 `Renderer` 的 `onError`，工具层看不见，模型也就没有自纠的机会。

## 决策

### 校验认出命名参数，并给出按位置写的调用

`validate` 新增 `named-arguments` 错误：在组件调用的参数列表里，`Ref` 紧跟一个空位（`Null`，或 `items = […]` 被解析成的 `Index{obj: Null}`）即判定为命名参数。错误里带上该组件按声明顺序的位置调用 `CardHeader(title, subtitle)`，模型照着改就行。

- 只报目录里已知的组件：未知组件已经有 `unknown-component` 这条自己的错误，不再叠一条。
- 按组件名去重：一条错误就够模型改掉这种写法，不必把每个实例都列一遍。
- 不报「参数个数超出签名」这种补充信号：`CardHeader("a", "b", "c")` 这类历史写法一直是被接受的，收紧它属于另一件事。

### `get_schema` 固定加一句参数按位置传

签名保留 `name: type` 形式（它要说清类型），在 `Schema for N components.` 之后加一句「Arguments are positional…keep `name = value` out of the call」。改写 43 条签名去伪装成调用示例，比这一句贵得多，而且类型信息会丢。

## 后果

- 写出 `name = value` 的模型会在同一轮收到工具错误（ADR-0115 的闭环），用户看不到中间那几次失败。
- 校验与真实渲染之间的盲区缩小了一块，但没有消失：剩下的语义问题（字符串传给数字参数、必填参数漏传）仍然只能在渲染器里发现。前端对「空壳卡片」仍然没有兜底提示，那是另一条待办的线。
