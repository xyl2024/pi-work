# ADR-0075: 文件与 git 的读取走参数化访问层，H5 只读接在同一条渲染路径上

Date: 2026-11

## 状态

Accepted。落地 ADR-0074 之后的面板一节，补充 ADR-0069（能力面白名单）。

## 背景

H5 页面要能看文件与 git 改动，但不能用桌面那套接口：`/api/files`、`/api/git` 在登录墙后面，H5 访客没有登录态；两者又都按绝对路径工作，H5 只被授权一个 cwd。同时桌面端的行为与视觉必须零变化，`FileExplorer` / `FileViewer` 及其子组件、`GitDiffView` 都不能各自长一份 H5 版本。

## 决策

- **文件访问是一个注入的接口**：`lib/client/file-access.ts` 的 `FileAccess` 覆盖列目录、读文本、写文本、图片/媒体 URL、监听 URL、文件 diff、文件在 HEAD 的内容、仓库状态。桌面实现 `DESKTOP_FILE_ACCESS` 就是原来那些 `fetch` 调用；H5 实现 `createH5FileAccess(slug)` 全部打 `/api/h5/<slug>/*`。组件通过 `FileAccessProvider` 取用，默认值是桌面实现，所以桌面没有改接线。`readHeadText(cwd, filePath)` 的 `cwd` 是 `string | null`：桌面形态没有 cwd 就不发请求、直接当「没有基线」，H5 形态的 cwd 由 slug 在服务端定，客户端传 `null`。两个实现共用 `fetchHeadText` 与 `json` 两个助手，不各抄一段 `fetch`。
- **只读是 H5 访问层的唯一形态，不靠能力面多一档**：`createH5FileAccess` 没有「可写」分支，`readOnly` 恒为 `true`、`writeText` 恒抛 `read_only`，写通路只由注入层与服务端只读路由保证。能力面的 `actions` 仍是 spec 那 6 项，不为只读加字段。`FileExplorer` 在 `readOnly` 下不渲染新建 / 上传 / 改名 / 删除菜单项，禁用拖拽投放；`MonacoViewer` / `MarkdownViewer` 不显示编辑入口。桌面一行逻辑都不变。
- **H5 的文件路径是 cwd 相对的伪绝对路径**：侧栏 explorer 的根是 `"/"`，`joinFilePath` / `getRelativeFilePath` 因此照旧可用；`FileAccess` 实现剥掉前导斜杠，服务端只接受相对路径。这样「相对哪」这件事只在一个地方决定。
- **越界防护在服务端做两道**：`resolveH5Path(cwd, requested)` 先拒绝绝对路径与盘符路径，再用 `path.resolve` 保证落在 cwd 内（`..` 挡在这里），最后 `fs.realpathSync` 比对真实路径，挡住指向 cwd 外的符号链接。越界返回 403，不存在返回 404。`GET /api/h5/<slug>/file` 在通过校验后复用桌面 `handleFilesGet` 的 `read` / `watch` 分支，所以图片、Range、大文件限制与桌面一致；`type` 参数只放行这两个值，写操作根本没有导出的处理函数。
- **右缘按钮列由 `panelKinds` 推导**：`lib/shared/h5-panel.ts` 的 `h5PanelAccess` 把能力面的 kind 翻成按钮 id（`file` 对应面板但不占右缘，`gitDiff` 占据右缘的 gitDiff 按钮），`h5RightBarConfig` 把白名单之外的按钮置为不可见。`RightBarColumn` 一行未改。`h5PanelOpenable` 同时守住「面板开关不打开白名单外的 kind」——即使能力面里混进了桌面专有的 kind 也打不开。
- **窄屏的覆盖由布局配置决定，桌面不动**：`ShellLayout` 只在区域声明 `collapse: "overlay"` 时把紧凑断点下已打开的右面板改为 `position: fixed` 的覆盖层（宽 88%）；桌面布局的右面板仍是 `inline`，保持原来的内联宽度与 `app/globals.css` 的移动端样式。H5 在 `deriveH5ShellConfig` 里把右面板的 collapse 改成 `overlay`，断点判断仍只在外壳里做一次。

## 后果

- H5 的文件树、文件内容、git 面板与桌面共用组件，只有数据来源与只读与否不同；新增一种面板 kind 只需要改服务端白名单与 `h5-panel.ts` 的映射。
- 只有 H5 在窄屏下把右面板当覆盖层；桌面窄屏行为与迁移前逐像素一致。
- markdown 里的相对图片仍解析成 `/api/files/...`（ADR-0068），在 H5 下加载不出来。这是既有的图片解析路径，本次没有改，留待把图片解析也纳入 `FileAccess` 时处理。
- 越界防护由 `tests/unit/h5-files-route.test.ts` 用临时目录与真实符号链接守住；客户端接线由 `tests/unit/h5-file-access.test.ts` 用假 `fetch` 守住 URL 形状（含 `/api/h5/<slug>/git/content?file=` 与桌面的 `/api/git/content?cwd=&file=`）；按钮白名单由 `tests/unit/h5-panel.test.ts` 守住。
