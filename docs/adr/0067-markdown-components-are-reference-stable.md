# ADR-0067: markdown 组件注册表引用恒定，流式与点击等动态值走 context

Date: 2026-08

## 背景

对话正文里的 markdown 图片（`![](/api/files/...)`）在页面上一直闪。原因是组件注册表被当成「随参数变化的东西」：`useMarkdownComponents(isStreaming, onImageClick)` 把 `img` / `code` 写成内联箭头函数，并用 `useMemo` 缓存整个注册表，依赖是 `[isStreaming, onImageClick, piWorkUiReply]`。

React 按组件类型函数做 reconcile，箭头函数每次重算都是新类型，同一段 markdown 里的 `<img>`、代码块会被卸载再挂载。依赖里最不稳定的一环是 `piWorkUiReply`：ChatWindow 每次渲染都新建 `onSendPrompt` 对象，于是聊天窗口一重渲染，图片就重新发一次请求、重新走一遍 loader。流式输出、计时器、SSE 都能触发，看起来就是「一直闪」。

## 决策

- markdown 组件注册表导出为模块级常量 `MARKDOWN_COMPONENTS`，`useMarkdownComponents` 这个 hook 取消。`code`、`pre`、`img`、`a` 都是模块级组件，引用永远不变，React 不会因为上游渲染而重挂载它们。
- 动态值不进注册表：`isStreaming`、`onImageClick` 由 `MarkdownRuntimeProvider`（message-view 的 context）注入，`piWorkUiReply` 沿用已有 context。渲染点只负责包 Provider，Provider value 用 `useMemo` 稳定。
- 没有 Provider 的 markdown 渲染点（文件预览、Skill 详情、Scheduler 输出）拿到空 runtime，行为退化为无点击放大，与加这个 context 之前一致。
- 顺带把 ChatWindow 的 `onSendPrompt` 提成 `useMemo`，减少整条消息的无效重渲染——这是病史，不是主因。

## 后果

- 图片、代码块、diff、mermaid 在父组件重渲染时保持同一 DOM 节点，不再重新请求、不再闪。
- 新增「往 markdown 组件里塞动态值」的写法必须走 context，不能回头加参数——加参数就会重新引入按参数重建组件类型的隐患（`tests/unit/message-markdown-image-remount.test.ts` 盯着这条：父组件重渲染后 `<img>` 必须还是同一个节点）。
- 无 Provider 的渲染点里 markdown 图片现在由 `MarkdownImage` 接管（带加载失败提示），不再是 ReactMarkdown 的原生 `<img>`。
