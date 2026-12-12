# ADR-0165: `pi_work_ui` 去掉 `search`，只剩 list / get_schema / render

Date: 2026-12

## 状态

Accepted。修订 ADR-0115 里「四个 action」的接口形状，以及 ADR-0164 里描述 `search` 回答「没有匹配的组件」的那几句。

## 背景

`search` 解决的问题是「不知道组件叫什么」。它按名称、分组、用途描述、以及一份手写的中英文词表做子串匹配，返回命中项的名字、分组、极简签名和一句话用途。

ADR-0164 把目录从 82 个组件砍到 41 个、从 9 个分组砍到 6 个之后，这个前提塌了一半：

- `list` 现在只有 715 字符、8 行，一次调用就能把全部 41 个名字按分组读完。搜索再准，也只是把一份已经能整份装进上下文的清单，换成更短的一份。
- 词表（`chinese-terms.ts`）是 search 独有的第二份定义：`PI_WORK_UI_GROUP_TERMS` / `PI_WORK_UI_COMPONENT_TERMS` 跟生成出来的组件名与描述平行手写，加一个组件忘了加词条，中文就搜不到它。这正是 ADR-0115 想消灭的「三份平行定义」，只是换了个地方复现。
- 组件少了以后，模型不搜也能选对。多一次 `search` 往返，换来的是它还得再调一次 `get_schema`——两次调用描一条本可以一次读完的清单。

## 决策

删掉 `search`：

- `PI_WORK_UI_SEARCH_ACTION` 从 `PI_WORK_UI_ACTIONS` 里移除，action 变成 `list` / `get_schema` / `render` 三个，`query` 参数一并从工具 schema 里删掉。
- `searchPiWorkUiComponents`、`PI_WORK_UI_SEARCH_LIMIT`、`searchableText` 从目录模块里删掉。
- `lib/shared/pi-work-ui-catalog/chinese-terms.ts` 整份删除——它只为 search 存在。
- 调用顺序变成：会话首张卡片前 `list` 一次，然后 `get_schema` 读需要的签名，`render` 提交。系统提示块、工具的 description / promptSnippet / promptGuidelines 与其中文译文同步改口。
- 未知组件的建议文本从「Call search or list」改成「Call list」。

## Considered options

- **留着 search，只删中文词表**。英文名与描述的子串匹配还能用，但「图表」「折线图」这类中文查询会整片落空，而那正是 search 唯一还值一点钱的地方。
- **留着 search，词表改成从描述自动生成**。描述是英文的，中文查询依然无解；要么维护中文描述，那是更大的第二份定义。
- **删掉 `list`、只留 `get_schema`**。`get_schema` 一次最多 12 个名字，41 个要分四次问，且它不会告诉你还有哪些名字存在——`list` 是唯一能一次看完目录的入口。

## Consequences

- 模型为了画一张卡片从「3 次调用」降到「至多 2 次」（已知签名时 1 次）。
- 中文查询能力归零：模型现在只能按 `list` 给的名字和 `get_schema` 给的英文描述来选组件。目录小到 41 个，名字本身（`LineChart`、`PieChart`、`CardHeader`）足够自解释。
- `chinese-terms.ts` 删除后，`PI_WORK_UI_COMPONENT_TERMS` 与组件名一一对应的那条测试也一并去掉；目录完整性改由「分组里出现的名字集合 == 组件集合」守住。
- ADR-0164 里「搜『表单』『表格』『按钮』现在明确回答没有匹配的组件」这句话不再成立，那些名字现在只会在 `list` 里缺席、在 `get_schema` 里被当作未知组件拒掉。
