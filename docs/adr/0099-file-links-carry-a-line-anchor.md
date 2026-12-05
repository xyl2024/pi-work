# ADR-0099: 文件链接可以带行号，但标签页仍然一个文件一个

Date: 2026-12

## 状态

Accepted。

## 背景

agent 常写 `[tests/unit/a.test.ts](/repo/tests/unit/a.test.ts:56)` 这种带行号的链接，指到某一处代码。之前 `resolveFileLink` 会把 `:56` 当成路径的一部分（或整条判成外部 scheme），点开是一个不存在的文件，或者干脆不是链接。

行号有两个落点：链接的解析、以及打开后「停在哪儿」。前者容易，后者要决定「行号算不算文件身份的一部分」。

## 决策

- **行号在链接解析层剥掉**：`lib/shared/file-link.ts` 用 `:(\d+)$` 取尾部的行号，剩下的部分才走路径归一化，`FileLinkTarget` 多一个可选 `line`。剥离发生在 scheme 判定之前，否则 `a.ts:7` 会被 `^[a-zA-Z][a-zA-Z0-9+.-]*:` 误认成 `a.ts:` 协议。行号 `0` 与非数字的尾冒号（`a:b.ts`）不算行号，留在路径里。
- **行号是标签页参数，不是标签页身份**：`fileTabId` 仍然只由路径决定，`params` 里多一个可选 `line`。同一个文件的两次点击复用同一个标签页，只更新 `line`，然后激活它。
- **定位靠 `revealKey`**：标签页的 `openCount` 作为 `revealKey` 一起下发到 `FileViewer → MonacoViewer`。`line` 变了要滚，`line` 没变但用户滚走了再点同一行也要滚，而路径不变时 FileViewer 不会重挂载——所以定位 effect 依赖 `revealKey` 而不只是 `line`。
- **markdown 文件按行打开时进源码模式**：预览渲染出的 DOM 与源文件行号没有对应关系，所以带行号的 `.md` 链接直接落到 `MonacoViewer`，行号才有意义；不带行号仍然是预览。
- **正文里的 chip 不变**：链接文字由 agent 写，tooltip 与标签页 tooltip 才补 `:line`，chip 里不多一层行号徽标。

## Considered options

- **一个行号一个标签页**（`file:/repo/a.ts:56`）。同一文件开五处就是五个标签页、五份 monaco model，标签栏也读不出它们的关系；行号是「看到哪儿」，不是「看什么」。
- **行号只在标签页打开时用一次，不落进 `params`**。刷新标签页、切走再切回就丢了锚点；落进 `params` 后这些路径自动带着行号。
- **markdown 里按行滚预览 DOM**。正文段落与源行号的映射在 react-markdown 里不可靠，会滚到看上去「差不多」的地方，比不滚更糟。
- **行高亮常驻**。定位后高亮一跳会让右侧面板变成「有个东西在等你处理」；`revealLineInCenter` + 光标位置已经够指认。

## Consequences

- 行号越界时被夹到文件末尾，不会报错。
- 链接里写列号（`:56:3`）目前不支持：`56:3` 不是数字后缀，会留在路径里解析失败。要支持就先在这里定列号的落点。
- `openCount` 从「纯统计」变成了「重新定位的触发信号」，改动它语义时要意识到这条依赖。
