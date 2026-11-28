# ADR-0068: markdown 图片 src 按本地文件路径解析

Date: 2026-08

## 背景

对话正文里显示图片原先要求 agent 手写 `/api/files/<绝对路径去掉开头斜杠>?type=read`。这是渲染层的实现细节（`encodeFilePathForApi` 的形状），让 agent 猜 URL 既别扭又容易出错：漏 `?type=read` 会拿到 400「Not a directory」，相对路径则直接 404（`resolveSrc` 是恒等函数）。

## 决策

- markdown 图片的 src 由 `resolveMarkdownImageSrc(src, baseDir)` 解析（`lib/shared/file-link.ts`）：绝对路径、`./` 或裸相对路径都当作本地文件，统一转成 `/api/files/<encode(路径)>?type=read`；相对路径以 `baseDir` 为基准折掉 `..`/`.`。
- 已经是 web 地址的东西原样放行：`data:`、`blob:`、`http(s):`、协议相对 `//host/…`、Windows 盘符路径按路径处理，已经成形为 `/api/files/…` 的 URL 也不再套一层。
- `baseDir` 由渲染点提供，走 `MarkdownRuntime` 的 context：聊天正文用会话 cwd，文件预览与 Skill 详情用该 markdown 文件所在目录（相对图片路径是相对于写文档的人，不是相对于会话）。没有 `baseDir` 的渲染点（Scheduler 输出）相对路径原样保留。
- lightbox 的画廊用同一个解析函数，否则点击时按原始 src 找不到索引，放大打不开。

## 后果

- agent 写 `![](/abs/path.png)`、`![](./shot.png)`、`![](shot.png)` 都能出图；写 URL 的旧习惯继续有效。
- 需要 `baseDir` 才能解析相对路径，所以新增 markdown 渲染点时要记得包 `MarkdownRuntimeProvider`，否则相对图片会 404。
- 路径解析不校验文件是否存在，也不限制在允许根目录内：不存在的路径就是一次 404 请求，页面显示加载失败提示。
