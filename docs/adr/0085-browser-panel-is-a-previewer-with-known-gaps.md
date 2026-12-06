# 内置浏览器面板是预览器，三条缺口如实记录而不修补

内置浏览器面板把 iframe 装进了右栏。它让「就地看一眼」成立，但它不是一个浏览器，也修补不了 iframe 天然带回来的三个缺口。我们选择把这三条缺口如实记录，而不是为每一条造一个看起来能用的补丁。

**我们决定**：

- **iframe 固定 `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"`、`referrerpolicy="no-referrer"`，不给 `allow-top-navigation`。** 目标页能把新窗口请求发出来，但顶不掉 Pi Work 本身；目标页拿不到 referrer，内网地址与项目信息不外泄。
- **地址栏的错误就地报在地址栏下方，错误文案来自归一化纯函数。** 纯函数不读全局，自身 origin 由调用方传入。

## 已知缺口（本轮不修）

**cookie 跨端口可见。** cookie 不区分端口：iframe 指向 `127.0.0.1` 上其它端口的服务时，那个服务能收到 Pi Work 的会话 cookie。本地开发场景里被嵌入的服务通常就是用户自己的，接受为已知风险；一旦未来支持嵌入任意外部站点，这条要重新评估。

**被目标站拒绝嵌入时没有任何可检测信号。** 跨源读不到 `contentDocument`，`load` 事件照常触发。界面上不承诺「检测到失败」，只提供常驻的「在系统浏览器打开」按钮作为出路。什么能在这个面板里打开，由目标站的 `X-Frame-Options` 与 `Content-Security-Policy: frame-ancestors` 决定：预览自己跑的应用、内网文档、`localhost` 一律可行，公网站点多数不可行。交付时要告诉用户这一点，避免把它当成 bug。

## Considered options

- **服务端反向代理绕过 `X-Frame-Options`**：需要开放正向代理，把信任边界变成 SSRF 与内网探测入口。明确不做。
- **剥离响应头再转发**：同上，且给站点的数据加上了一层我们自己的转发器，隐私更差。明确不做。
- **能力位探测 + 降级提示**：探测本身不可靠（加载失败与加载成功在事件层面无法区分），提示会误导。不做。
