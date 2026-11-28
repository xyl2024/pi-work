# ADR-0060: 代码高亮是一套 GitHub 配色的 token 变量，只有一层

日期：2026-11-27

## 背景

代码高亮散在三处，各自挑了主题：markdown 代码块、技能文件预览、shell 输出都用 `isDark ? vscDarkPlus : vs`，工具调用的 edit/write diff 则完全没有高亮（ADR-0049 原本禁止）。

`vs` 是 `#0000ff` 纯蓝关键字配 `#A31515` 暗红字符串，`vscDarkPlus` 是 VS Code 的蓝灰调。两者都跟这个产品的中性底（`#ffffff` / `#1e1e20`）不搭，也和项目里早已存在的 GitHub 色系（`--git-status-added: #2da44e`、`--git-status-conflict: #cf222e`、暗色下的 `#7ee787` / `#79c0ff`）不是一家人。

另外「明暗两套主题对象」这个结构本身是多余的：只要 token 色指向 CSS 变量，明暗切换由变量层完成，组件不需要知道当前是哪个主题。

## 决策

**配色取 GitHub 的语义色（Primer 语法高亮），不用终端 ANSI 色。** Claude Code 在终端里是 highlight.js 的 GitHub token 语义映射到 16 色 ANSI，具体色值随用户终端配色变化，照搬到 Web 上没有确定性；取它背后的那套色值才可复现。顺带的好处是关键字红、字符串深蓝、数字蓝、函数紫、注释灰——冷暖分布与本产品已有的 git status / diff 色同源。

**颜色只住 `--code-*` 七个变量，组件只住一份主题对象。** `.theme-light` / `.theme-dark` 各自定义 `--code-keyword`、`--code-string`、`--code-number`、`--code-constant`、`--code-function`、`--code-comment`、`--code-tag`；`lib/client/code-theme.ts` 的 `codeTokenStyle` 把这些变量映射到 Prism token 名。因为是变量而非色值，明暗只有一份主题对象，`isDark` 不再进入高亮决策。

**`--code-number` 同时承载 number / symbol / property / attr-name / variable / operator。** 它们在 GitHub 主题里本来就是同一个蓝；分成六个变量只是给「将来要分开」预先付账。

**diff 行内高亮用第二套渲染器，但共享同一份 token 样式。** `SyntaxHighlighter` 无法在行内插入行号列（它整段渲染成 `<pre>`），所以 `components/renderers/CodeTokens.tsx` 直接用 refractor 的 hast 树按换行切行，返回每行的 token 片段。两套渲染器读同一个 `codeTokenStyle`，换主题仍然只改一处。

**diff 行内高亮按「连续同侧段」分组，不逐行高亮。** 连续 `add` 行是同一份新文件内容、连续 `del` 行是同一份旧文件内容、连续 `context` 行是未改动片段，各自成段后一次高亮，跨行的块注释、模板字符串不会被逐行切断。段数等于改动块数，通常个位数。

**diff 行的正文改用 `--text`，红绿只由底色与 +/- 符号承担。** 原来是整行 `--diff-add-text` 绿色前景，token 色会被这层绿盖住一半；改成正文黑/白之后，底色说明「这行是增还是删」，token 色说明「这段代码是什么」，两件事各归各的元素。

## 取舍

- diff 行内高亮的 token 里仍有绿色系（`--code-tag`、部分语言的 string）。在新增行的浅绿底上辨识度会降一点，但不像原来 `vs` 主题那样与行级绿正面撞色——这正是 ADR-0049 当初拒绝行内高亮的理由失效的地方。
- refractor 会进 client bundle。它自带常用语言（common 子集），未注册的语言直接退化成纯文本，不会报错；代价是包体积比 `react-syntax-highlighter` 的按需语言更大。
- bash 面板标题行的命令也走高亮，长命令在 `pre-wrap` 下可能把一个 token 拆到两行，颜色不会丢。
- 代码块外观与原来不完全一致：注释更灰、字符串由红转深蓝，暗色下饱和度整体降了一档。

## Considered options

- **照搬 Claude Code 的 ANSI 主题名（blue/cyan/green/red/yellow）。** 落到浏览器上必须先假定一套终端配色，等于凭空发明色值；弃。
- **直接用 `one-light` / `one-dark` / `ghcolors`。** `ghcolors` 名不副实（青蓝 + 品红）；one 系列是低饱和暖调，与产品的冷灰底和蓝色 accent 不同调；弃。
- **为每处各留一个主题常量。** 四份色值四个来源，换主题要改四处，违反「一处定义」；弃。
- **diff 用 `SyntaxHighlighter` 逐行渲染。** 每个实例都是完整 `<pre>`，行号列与 `display: flex` 的行容器无从插入；弃。
- **维持 ADR-0049「diff 不叠高亮」。** 用户明确要求 edit/write 的变更也能读代码，且换配色后原反对理由不再成立；该条由本文取代。

## 参见

- ADR-0049（diff 块渲染约束）——本文取代其中「diff 块不叠语法高亮」一条；行号、折叠、截断、路径条等其余决策继续有效。
- ADR-0041（全局样式约束）——`--code-*` 属于 token 层，不新增组件内 `#hex`。
