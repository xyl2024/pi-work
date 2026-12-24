# ADR-0200: 删除内置浏览器面板

Accepted。取代 ADR-0085。

## 背景

右栏曾有一个 iframe 浏览器面板：地址栏、内嵌 iframe、「重新加载」与「在系统浏览器打开」。它是预览器而不是浏览器（ADR-0085 已记下三条缺口）：多数站点因 `X-Frame-Options` 与 `frame-ancestors` 根本嵌不进来，能嵌进来的也缺历史、缩放与开发者工具。真要读网页时用户直接开系统浏览器，这个面板与它带来的命令面板条目、地址错误文案、右键菜单一起占着位置却少有人用。

## 决策

- 删除 `BrowserPanel`、客户端内存 store、loader seam、地址归一化纯函数，以及它们各自的单元测试。
- 面板注册表移除 `browser` kind 与 `BROWSER_TAB_ID`；右栏描述符、命令面板入口、AppShell 的面板体与 loader effect 随注册表消失。
- 外部链接的右键菜单不再有「在右侧浏览器打开」，只保留文件链接的菜单。
- 删除只服务该面板的文案：`Browser`、`Open browser`、`Reload page`、`Open in system browser`、`Enter an address` 与三条地址错误，以及 `Open in browser panel`。
- `browser` 进 `RETIRED_RIGHT_SIDEBAR_KEYS`：用户 `config.yaml` 里既有的 `browser: false` 不改写也不迁移，只在读配置时忽略。
- `browser` 进 `DELETED_PANEL_KINDS`，钉住「不再复活」这条约束。

## 后果

- 右栏、窄屏底栏、命令面板与 H5 都不再有浏览器面板，`panel.browser` 命令随之消失。
- iframe 留下的缺口（cookie 跨端口可见、被拒嵌入无任何信号）不必再维护。
- 用户配置里残留的 `browser` 布尔值或 `order` 条目被解析层过滤，无副作用。
