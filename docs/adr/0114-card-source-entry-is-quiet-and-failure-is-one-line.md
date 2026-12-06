# ADR-0114: 卡片的源码入口默认收起，失败只留一行

Date: 2026-12

## 状态

Accepted。

## 背景

`pi_work_ui` 的卡片是 agent 用 OpenUI Lang 现写的程序，用户读的是结果，不是代码。两种情况需要例外：卡片长得不对时用户想看出处（好反馈给 agent 或开发者），卡片彻底画不出来时用户需要知道「不是 agent 什么也没说」。

两种例外都不该改变卡片的日常形态：卡片是内容，不是控件面板。

## 决策

- **源码入口挂在卡片右上角，只在悬停或焦点进入时出现**：一个 `</>` 按钮，点开在卡片下方展开只读的原始 Lang（agent 提交的 `input.ui` 原文），再点收起。默认不显示，因此首屏与滚动时的视觉重量不变。
- **显隐写在 CSS 里**：`.pi-work-card__tools` 用 `opacity` 与 `:hover` / `:focus-within`，展开时靠 `data-open` 常驻。`@media (hover: none)` 下常显——触屏没有悬停，藏起来就等于没有这个入口（同 `.process-fold-actions`）。不做 `onMouseEnter` 改 style（DESIGN 第十节）。
- **失败提示取 `onRenderError`**：卡片最终态（非流式）解析出错时，骨架换成一行 `This card could not be displayed`，不渲染错误文本、不渲染堆栈。流式期间一律骨架：半截程序的报错是噪音，不是信息。
- **文案进两份词典**：`View source`（已有）、`This card could not be displayed`（`i18n-dict/en.ts` 与 `i18n-dict/renderers.ts`）。

## Considered options

- **源码入口常显**。多一个按钮就多一处抢注意力，而它一天用不上一次。
- **把错误信息（未知组件名、位置）显示在卡片位置**。对用户没用，还会让一屏塞满英文诊断；这些留给工具返回的错误通道交给模型自纠（ADR 里另记）。
- **失败时整块隐藏**。用户会以为这条回复什么都没产出，只剩困惑。

## Consequences

- 触屏上右上角有一个常显按钮，压在卡片右内边距上。卡片自己的内容需要留出这点空间，组件库的头部区域通常自带。
- 悬停按钮与卡片内容共用 `:focus-within`：在卡片里的表单控件上敲键盘时按钮也可见。这是有意的，键盘用户没有别的方式摸到它。
- 失败提示不区分「语法错」「未知组件」「缺 root」，因为区别只对 agent 有意义。
