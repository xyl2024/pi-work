# ADR-0167: 图片组件的 src 走文件 API，本地路径因此可渲染

Date: 2026-12

## 状态

Accepted。扩展 ADR-0166 的自定义组件通道；沿用 ADR-0115 的「一个概念一处定义」。

## 背景

`Image` / `ImageBlock` / `ImageGallery` 把 `src` 原样塞进 `<img>`。模型看图的环境是本机——截图、构建产物、图表导出的路径都是 `shots/build.png` 这种。浏览器把 `src` 当相对当前路由的 URL 请求，于是卡片里永远是坏图。

markdown 那边早就解决了：`resolveImageSrc(src, baseDir)` 把绝对路径、相对路径、Windows 盘符路径、`file://` URL 统一换成 `/api/files/<path>?type=read`，`handleFilesGet` 按图片流式返回。聊天气泡里的图片因此能显示本地文件。卡片缺的只是这一步。

## 决策

### override，不新增组件名

`library.ts` 里 `extend({ components: { add, override } })` 分两路：`Timeline` 是 `add`，三个图片组件是 `override`——按名字替换 schema 与渲染，签名不变。

不新增 `LocalImage` 之类的原因：目录会凭空多一倍图片名字，模型要在两个名字之间选，而它们的差别对它不可见；历史卡片里写的是 `Image`，新增名字就得让老程序继续走老渲染。override 让一个名字只有一个行为。

`add` 的三条 Timeline 组件与 `override` 的三条图片组件也不能混在同一数组里：上游 `extend` 见到 `add` 里出现已存在的名字会直接抛 `Component "Image" already exists. Use override.`

### 基准目录通过 React context 进来

相对路径需要 `cwd` 才能解析，而 `cwd` 是会话级状态，不能放模块变量（并行会话会串味）。所以：

```
MessageView.cwd
  → PiWorkUiCards.cwd
    → OpenUiCard.cwd
      → PiWorkUiImageBaseProvider
        → usePiWorkUiImageBase()   ← 三个图片组件读它
```

context 定义在 `custom/image-base.ts`，只依赖 `react`。这是为生成脚本留的边界：`library.ts` 会被 node 加载去 `toSpec()`，引 `@/components/**` 会把 client 侧整条 import 链拽进脚本。

渲染体拆成 `PiWorkUiImage` / `PiWorkUiImageBlock` / `PiWorkUiImageGallery` 三个大写命名的组件，`component:` 里只渲染它们、不调 hook——否则 `react-hooks/rules-of-hooks` 认不出 `component` 里的 hook 调用。

### `file://` 归到同一个函数

`resolveMarkdownImageSrc` 更名为 `resolveImageSrc`：它现在服务 markdown 与卡片两处，名字不该绑在 markdown 上。顺手补了 `file://` 支持——`file:///home/x`、`file://localhost/home/x`、`file:///C:/x` 都剥成路径再走原有分支。此前 `file://` 命中 `SCHEME_RE`，被当作 web URL 原样透传，等浏览器自己失败。

## Considered options

- **在 `OpenUiCard` 里改 program 文本（正则替换 src）**。要从 OpenUI Lang 里认出图片语句，等于在解析器外面重写解析器。
- **让 `/api/files` 之外再开一条 `?type=image` 相对路径端点**。多一套路由做同一件事；`resolveImageSrc` 已经把路径归一化，直接复用。
- **把 `cwd` 传成 prop 给每个图片组件**。会改动三个组件的签名，而签名是模型可见的目录内容，为一个纯客户端语境泄漏实现细节。

## Consequences

- 卡片里的图片与聊天气泡里的图片走同一套路径解析，行为一致：绝对路径、相对 cwd 的路径、Windows 盘符、`file://`、`http(s)`、`data:` 都能显示。
- 三个组件的签名没变，`catalog.generated.ts` 只有 `description` 变了，模型因此知道「src 也可以是本地路径」。
- `PiWorkUiCards` / `OpenUiCard` 各多一个 `cwd` prop，`MessageView` 多传一个参数。
- 没有 `cwd` 时（卡片渲染在 `MessageView` 之外）相对路径不解析，跟改动前一样落空；绝对路径和 URL 照常。
