# ADR-0166: 目录开始容纳自己定义的组件，第一个是 Timeline

Date: 2026-12

## 状态

Accepted。扩展 ADR-0115 的「目录只有一份定义」与 ADR-0164 的「目录 = 上游减去退场」。

## 背景

目录此前是纯投影：`openuiLibrary` 减去退场名单。agent 能用的每个形状都由上游 `@openuidev/react-ui` 决定，我们只能删不能加。ADR-0165 把目录削到 41 个之后，缺的东西变得具体——`Steps` 只能表达「有序流程的第几步」，表达不了「几点发生了什么」：事件可以并发、可以不关心顺序、每条要带自己的时刻。

这类缺口不能靠上游改，也不想再往 markdown 里塞散文，所以目录需要一条自定义组件的通道。

## 决策

### 一个库实例，两个用途

`lib/shared/pi-work-ui-catalog/library.ts` 成为库的唯一出口：

```
openuiLibrary                         上游 82 个
  .extend({ components: { add: CUSTOM } })   → piWorkUiRenderLibrary   渲染器用
  .extend({ components: { remove: RETIRED } }) → 生成目录用
```

两处消费同一个模块：`components/renderers/OpenUiCard.tsx` 动态 import 它当 `Renderer` 的 `library`；`scripts/generate-pi-work-ui-catalog.mjs` import 它再 `toSpec()` 写 `catalog.generated.ts`。`list` 里能看见的名字、`get_schema` 能读到的签名、`render` 校验认的组件，因此天然一致。

退场名单只加在生成侧。渲染器那边不删——ADR-0164 定下的「历史卡片不能变空白」继续成立，只是现在它多了一层含义：渲染器是「上游全集 + 我们加的」，目录是「上游全集 + 我们加的 − 退场」。

### 生成脚本换加载方式

脚本原本用 `createRequire` 直接 require 上游包。自定义组件是 `.tsx`，node 不能直接加载，所以脚本改成先 `await import("scripts/ts-source-hooks.mjs")`（项目里已有、给 `verify-status-git-gate.mjs` 用的同一套 hooks），再 import `library.ts`。代价是生成脚本启动从几十毫秒变成三秒左右，开发期一次性操作，可以接受。

### 分组由自定义组件自己声明

上游的 `extend` 只能删分组条目，不能新增。所以 `custom/timeline.tsx` 额外导出 `PI_WORK_UI_CUSTOM_GROUPS = { Timeline: "Layout", TimelineItem: "Layout" }`，生成脚本把它们从 `Ungrouped` 提升进指定分组。分组信息与组件定义住在一起，脚本里没有第二张映射表。

### Timeline 的形状

```text
Timeline(items: TimelineItem[])
TimelineItem(time, title, details?, variant?)
```

与 `Steps` 的分工写进了两个 `description`：

- `Steps` 是编号流程：顺序固定、条目无时刻、编号由位置决定。
- `Timeline` 是时刻序列：每条自带 `time` 标签，可以并发、可以缺细节、可以没有「第几步」的概念。

视觉上两者共用同一根竖线与同一套排版（`--openui-space-*` / `--openui-text-*`），差别只在节点：`Steps` 是 24px 的编号圆环，`Timeline` 是 8px 的实心点。`variant`（`neutral` / `info` / `warning` / `error` / `success`）只给点改色，沿用 `Callout` 的词汇，不新增一套状态命名；连线颜色仍是 `--openui-sunk`，一条时间线的骨架不因其中一条事件是错误而变色。

`details` 走上游 `MarkDownRenderer`，与 `Steps` 内联 details 的处理一致。

## Considered options

- **只在上游组件里挑，不自定义**。`Steps` 加 `Accordion` 拼出来的东西读起来不是时间线：没有时刻这一栏，也无法让某条事件用颜色自证性质。
- **把 `Timeline` 的 spec 手写进 `catalog.generated.ts`**。手写会被下一次生成覆盖；另存一份又变成两份定义，正是 ADR-0115 要消灭的东西。
- **自定义组件写成 `.mjs`（`createElement` 而非 JSX）让脚本直接 require**。省掉 hooks，但渲染树要手写 `createElement`，可读性换来的只是脚本启动快三秒。
- **样式用 CSS module 放在组件旁边**。node 侧加载 `.tsx` 时 `import "./x.module.css"` 无法解析，会让生成脚本整条链断掉；样式因此落在 `app/globals.css`，跟 `pi-work-card` 一族放一起，那里本来就是这个位置。

## Consequences

- 目录从 41 个变成 43 个，`Layout` 组末尾多了 `Timeline` / `TimelineItem`。
- `zod` 从 devDependencies 提到 dependencies：自定义组件在浏览器运行时也要它（上游两个包都只把它列为 peer）。
- 新增自定义组件现在是一条固定的三步路：写 `custom/*.tsx` → `library.ts` 已经会 add → 重跑生成脚本。不需要改工具、提示或校验。
- 生成脚本依赖 `scripts/ts-source-hooks.mjs`。那个文件此前只服务于一个校验脚本，现在成了构建产物的一部分，改动它会同时影响两边。
- `PI_WORK_UI_CATALOG_SOURCE` 从 `openuiLibrary.extend().toSpec()` 改成指回 `library.ts`，因为「真源」不再是上游包的导出，而是我们那个模块。
