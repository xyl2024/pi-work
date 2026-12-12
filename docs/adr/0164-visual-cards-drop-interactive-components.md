# ADR-0164: 可视化卡片只留形状，表单/表格/按钮/标签退出目录

Date: 2026-12

## 状态

Accepted。修订 ADR-0115 里「OpenUI 组件库全部 82 个组件都暴露」的决定。

## 背景

`pi_work_ui` 原来把上游 `@openuidev/react-ui` 的 82 个组件全量暴露给 agent：`list` 列出它们，`search` / `get_schema` 能查到它们，`render` 的校验认得它们。这里面有一大批是「能交互的」——表单（19 个）、按钮（3 个）、可编辑表格、弹窗——卡片因此不只是展示，还是一个能填能提交的界面。

实际用下来，卡片身上的交互没带来相应的价值：填表提交要用户再按一次发送（ADR-0116），一次回复里真正需要用户填的东西更适合走 `ask_user_questions`；而表单/表格/按钮让 `list` 的输出、签名文本和搜索命中都变长，模型为了画一张折线图要先淹没在一堆 `FormControl`、`SwitchItem` 里。卡片该做的是「把一段话说成图形」。

## 决策

从目录里退掉 36 个组件：

- `Modal`
- Content 里的 `TextContent`、`MarkDownRenderer`、`CodeBlock`、`InlineHeader`
- Tables 整组：`Table`、`Col`、`EditableTable`
- Forms 整组 19 个
- Buttons 整组：`Button`、`Buttons`、`IconButton`
- Data Display 整组：`TagBlock`、`Tag`、`Icon`、`EntityList`、`ListBlock`、`ListItem`

上游的 `Library.extend({ components: { remove } })` 会连带检查父组件的 props 联合类型：某个 props 只剩被删类型时会报错。据此级联再退掉 5 个只剩这些类型的父组件：`IconText`（`icon` 只能是 `Icon`）、`CompositeCardItem` / `CompositeCardBlock`（`footer` 只能是 `Button`）、`VisualCardItem` / `VisualCardBlock`（`tag` 只能是 `Tag`）。目录最终是 41 个组件、6 个分组，`Tables` / `Forms` / `Buttons` / `Data Display` 四个分组随之消失。

生成脚本 `scripts/generate-pi-work-ui-catalog.mjs` 持有这 36 个名字，用同样的 `extend` 驱动级联，把结果写进 `catalog.generated.ts` 的 `PI_WORK_UI_RETIRED_COMPONENTS` 和过滤后的分组、签名、参数表。目录、搜索、`get_schema`、`render` 校验都从这份生成物读，因此三处天然一致。

**渲染层不动**：`OpenUiCard` 继续用上游完整的 `openuiLibrary`。历史会话里的卡片是用旧目录画的，里面可能就有 `TextContent`、`Table`、`Button`；渲染层也收窄的话这些卡片会变成空白或者「无法显示」。校验在工具执行时就拒掉了新程序里的退场组件，渲染层认不认得它们对当下的生成过程没有影响。

## Considered options

- **渲染层也收窄**（`OpenUiCard` 用 `extend` 之后的库）。收益只是「模型偷偷用了退场组件也画不出来」，代价是历史卡片静默变空，且这种拒绝在校验之后才发生，用户看到的是空白而不是错误。
- **只改目录、不跑 `extend`**，手工维护一份 exclude 列表。签名文本里仍然写着 `Card` 可以塞 `TextContent`，模型照着签名试一次就被未知组件拒掉，白烧一轮。
- **保留表单与按钮，只退表格与标签类**。表单是这批组件里唯一有真实交互价值的一族，但它拖着一整条 `Buttons`、`FormControl`、`Input` 的依赖链；留一半会让 props 联合类型失去完整性。要么整族在，要么整族走。

## Consequences

- `list` 的输出从 82 项降到 41 项，四个分组消失；搜索「表单」「表格」「按钮」现在明确回答「没有匹配的组件」。
- 卡片不能再向用户收任何输入。要用户答问题用 `ask_user_questions`，要用户确认就在正文里问一句。
- 系统提示与其中文翻译里的例子从 `root = Stack([TextContent("headline"), table])` 换成 `root = Stack([header, trend])`。
- 退场组件的名字仍然算「未知组件」，`render` 会带着相近名字的建议把它们拒掉；这条路径由 `pi-work-ui-tool.test.ts` 的用例守着。
- `Tag`、`Icon` 退场后，`Card` 里也不再能用状态标签点缀；需要状态表达时用 `Callout` 或卡片分组的 `ContextCardItem` 文案。
- 上游小版本升级时，`extend` 的报错格式若变，生成脚本会直接抛错而不是生成一份残缺目录；跑一次 `node scripts/generate-pi-work-ui-catalog.mjs` 就知道。
