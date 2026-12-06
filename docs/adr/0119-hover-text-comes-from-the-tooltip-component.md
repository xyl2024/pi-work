# ADR-0119: 悬浮文字只走 Tooltip 组件，原生 title 只留给可访问名

Date: 2026-06

## 状态

Accepted。

## 背景

界面里散着一批原生 `title` 属性当 tooltip 用：图标按钮、被截断的路径、图表色块、目录条目。原生 title 由浏览器画，样式跟不了设计语言（`--bg-elevated` 底 + 一档阴影、12px 字、`--font-sans`），延迟由浏览器决定（多数 1s 起），深色主题下还会出现浏览器自带的浅色气泡。同一个界面里于是并存两套长相的悬浮提示。

仓库原本就有 `components/ui/Tooltip.tsx`（Radix 封装，`IconButton`、`TruncatedText`、`RightBarButton` 等在用），全局样式也已为它兜住 `pointer-events` 与动画（ADR-0041）。缺的是一条「不许再用原生 title」的线。

## 决策

- **悬浮提示一律走 `<Tooltip content={...}>`**，包住单个元素；`content` 为空（`undefined` / `null` / `""`）时组件直接渲染 children，所以 `title={x ?? undefined}` 这类条件值可以原样传，不必在调用处写分支。
- **`title` 不再是提示的载体**：图标按钮、只有图标的控件把文字放在 `aria-label` 上，可见文字足够时连 `aria-label` 都不加。仍保留 `title` 的地方只有两处，都不是提示：`<iframe title>` 与嵌入代码 HTML 字符串里的 `title` —— 它们是可访问名，删掉等于让 iframe 变哑。
- **截断文字也走 Tooltip**：显示短路径、tooltip 给完整路径的组合继续保留，因为调用处显示的是 `shortenPath` 之类的加工结果，`TruncatedText` 只在「显示文本本身就是完整文本」时适用。
- **禁用态控件不额外包一层 span**：Radix trigger 在 `disabled` 的按钮上不触发，与 `IconButton` 的现状一致；这类提示多为瞬态（`导出中…`），不为它引入包裹元素去干扰排版。
- 守卫：`tests/unit/native-tooltip.test.ts` 用 TS 解析器扫全仓 `.tsx`，内建元素（小写标签）上出现 `title` 属性即失败，`iframe` 例外。

## Considered options

- **只保留原生 title，删掉 Tooltip 组件**。零成本，但外观、延迟、主题都由浏览器决定，且无法承载多行、按钮、富文本提示；交互式 tooltip（`interactive`）也就没了。
- **在 `app/globals.css` 里给 `[title]` 做样式**。原生 title 不是 DOM 节点，CSS 碰不到。
- **写一个全局 `title` → tooltip 的运行时劫持（监听 mouseover 读属性再自己画）**。能一次覆盖，但把「提示内容」变成运行时反射，SSR 与交互式提示都要另开旁路，调试时也看不出元素到底带不带提示。
- **给禁用态统一包 `<span>` 兜 trigger**。会让每个被包裹控件多一层盒模型，`width: 100%`、flex 对齐都要重新对；收益只是一个瞬态提示。

## Consequences

- 悬浮提示的长相、延迟、层级只有一处定义，改 `Tooltip.tsx` 就是全站生效。
- 新增控件的成本是多一层 `<Tooltip>`；忘了写会被守卫测试拦下。
- 守卫只认内建元素：把提示写成自定义组件的 `title` prop（如 `SettingsRow title`）不会被拦，因为那是标题而不是提示。
