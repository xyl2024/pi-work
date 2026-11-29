# ADR-0091: 文件链接渲染成图标 + 路径 chip，图标只分六个大类

Date: 2026-11

## 状态

Accepted。

## 背景

agent 在回答里写 `[app/page.tsx](app/page.tsx)` 这样的链接，点开就落到文件面板。之前它的样子和普通外链一样：正文色 + 虚线下划线，只有悬停时才从 tooltip 里读到完整路径。读者扫过一段回答时看不出「这一串是个文件、还是网页、还是强调文本」，也就不会想到它可以点。

仓库里已有一套按扩展名给出的 VS Code 图标（`components/files/FileIcons.tsx`，文件树、文件选择器、标签栏在用）：几十上百个彩色 svg，一次请求一张图。正文里内联它会有三个问题：彩色图标在流式输出中不断跳动抢注意力，与 DESIGN「不抢注意力」冲突；每个链接一个图片请求；几十种的粒度对「扫一眼知道这是个什么文件」是过量的。

## 决策

- **形状是 chip**：`icon + 路径文本`，`--bg-hover` 底、`--radius-xs` 圆角、等宽字体，`text-decoration: none`。悬停底色升到 `--bg-selected`，文字转 `--accent-hover`。图标与文本之间只有 4px 缝，chip 内部没有分隔线。
- **图标按大类给，不按扩展名给**：`lib/shared/file-kind.ts` 把文件名归到 `code` / `doc` / `data` / `image` / `archive` / `other` 六类，`components/files/FileKindIcon.tsx` 每类一个 16×16 描边字形，颜色取 `--accent`（悬停 `--accent-hover`）——图标是这个 chip 里唯一带色相的一层，它是「这一串可以点」的主要信号，灰度底只负责收边。
- **分类只看文件名**：`fileKindOf(name)` 用 `KIND_BY_NAME`（`Dockerfile`、`Makefile`、`LICENSE`、`.gitignore` 这类无扩展名或有歧义的名字）优先，再看最后一个点之后的扩展名。目录名不参与判断，`src/lib/x.ts` 与 `x.ts` 同类。
- **路径文本可截断**：chip `max-width: 100%`，文本层 `nowrap + ellipsis`，长路径不会把气泡撑破；完整路径仍在 tooltip 里，所以截断不丢信息。
- **只改正文里的文件链接**。文件树、标签栏、文件选择器继续用彩色 VS Code 图标：那些地方用户是在找具体文件，扩展名本身就是信息；正文里的链接是读完一段话之后的次要出口。

## Considered options

- **复用 `getFileIcon`（彩色 VS Code 图标）**。区分度最高，但正文里几十个彩色小图会盖过文字，且每链接一次图片请求；chip 底 + 彩色图标也会互相打架。
- **只加图标不加底**。图标孤零零挂在文字左边，看不出「这是一个整体」；chip 底是「这两半是一件事」的表达，不是装饰。
- **按语言给图标（TS / Python / Go 各自一个）**。回到扩展名粒度，维护成本与区分度都过界：正文场景里「这是代码」和「这是代码」几乎没有差别。
- **显示完整路径而不是链接文本**。markdown 的链接文本是 agent 自己写的，可能是 `这里`、也可能是别的叫法；覆盖它会与正文语义打架，所以 chip 只负责给文本加壳。

## Consequences

- 新增扩展名只需改 `lib/shared/file-kind.ts` 一张表；新增一类需要同时改 `FileKind` 类型、`GLYPHS` 和 CSS，类型检查会挡住漏改的一处。
- 认不出的扩展名落 `other`，图标退成「一个文件」，不比现在的纯文本更差。
- `data` 与 `code` 的边界是约定不是规则：`sql` 在 `code`（有语法结构、可编程），`json` / `yaml` / `csv` 在 `data`（是载荷）；要挪只改表里一行。
- 正文里的文件链接不再有下划线，可点击性靠 chip 底色、蓝色图标与悬停变色表达；这是 DESIGN「状态由元素本身表达」在链接上的落点。蓝色图标是整个 chip 里唯一的色相，灰度底再深也不抢它。
