# ADR-0112: 指向目录的文件链接定位资源管理器，不打开右侧面板

Date: 2026-12

## 状态

Accepted。

## 背景

markdown 里的文件链接一律走 `MarkdownLink`，点击就是 `openFile` → 右侧面板开一个 file 标签页。agent 也会写指向目录的链接（`[components/files](/repo/components/files)`），而右侧面板只能预览文件：打开目录要么报错，要么是一片空白。用户要的是「去那个目录看看」，那是左侧资源管理器的职责。

判断一个链接是不是目录，链接解析层（`lib/shared/file-link.ts`）做不到——它是纯函数，拿不到文件系统。

## 决策

- **目录判断落在点击那一刻**：`/api/files/<path>?type=stat` 返回 `{ isDir }`，`FileAccess.statPath` 是唯一入口。`type=stat` 分支放在 handler 里 `statSync` 之后，代价是一次 stat。列父目录再找名字的办法不行：`IGNORED_NAMES` 会把 `node_modules` 这类目录从列表里滤掉，于是它们被误判成文件。
- **编排是一个纯函数**：`openFileLinkTarget(target, { isDirectory, openFile, revealInExplorer })` 决定「定位」还是「打开」，探测失败按文件兜底。承接方没有资源管理器时（不注入 `revealInExplorer`）目录仍然打开面板，行为不倒退。
- **定位通道与右侧面板解耦**：`activeFilePath` 过去只有在 file 标签页打开时才有值，现在另有 `requestExplorerReveal(path)`（`lib/client/explorer-reveal.ts`）带着自增 `nonce`。`FileExplorer` 拿到请求后展开祖先目录与目录自身，目标行 `scrollIntoView({ block: "nearest" })`；`nonce` 变化意味着「同一个目录再点一次也要重新滚」。
- **用户看不见的目标也会被带到眼前**：侧栏折叠时打开侧栏，资源管理器分区折叠时展开它。定位的意义就是让那一行真的可见。
- **右键菜单跟着目标改口**：目录项是「下载」「在资源管理器中显示」，文件项仍是「下载」「在右侧面板打开」。

## Considered options

- **在链接上删掉目录的超级链接**（不渲染成链接）。目录链接是 agent 表达「这套代码在这」，去掉后用户只能自己去树里翻。
- **让右侧面板支持目录视图**。那是把文件树做第二遍，还要为它定义权限、拖拽与新建语义。
- **在 `resolveFileLink` 里猜**（看结尾有没有 `.`、看是不是已知扩展名）。误判代价是点文件链接去展开树、点目录链接去开空面板，比不猜更糟。

## Consequences

- 目录链接的点击多一次 HTTP 往返。`stat` 失败（路径不存在）时按文件处理，用户看到的是面板里的加载失败提示，而不是「什么都没发生」。
- `FileExplorer` 的 `reveal` 与 `activeFilePath` 是两条通道，共用一个「展开祖先目录」的形状；不要把它们合并——一个来自面板状态，一个来自一次性的用户动作。
- H5 的文件访问层不给 `statPath` 提供实现（返回 `null`），因此 H5 上目录链接保持原来的打开面板行为。
