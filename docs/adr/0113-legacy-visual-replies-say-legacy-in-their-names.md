# ADR-0113: 旧围栏路径靠命名标记为 legacy，不靠注释

Date: 2026-12

## 状态

Accepted。

## 背景

可视化回复从「回复里写 ` ```pi-work-ui ` 围栏 + JSON 组件树」迁到「调用 `pi_work_ui` 工具提交 OpenUI Lang」。旧路径不删：历史会话里的围栏块仍要照常渲染，用户不需要发现自己那一屏变了样子。但旧路径也不再演进，新代码引用它就是把两套协议重新缝在一起。

约定需要能被一个没读过这个 ADR 的人看见：他改卡片时不该误改旧解析器，也不该在 catalog / validate / OpenUiCard 里 import 旧模块。项目零注释（ADR-0040），所以这条约定不能写成 `// legacy, do not use`。

## 决策

- **命名与目录承担标记**：旧解析器搬到 `lib/shared/pi-work-ui-legacy.ts`，导出的名字全带 `Legacy`——`parseLegacyPiWorkUi`、`LegacyPiWorkUiNode` 系类型、`PI_WORK_UI_LEGACY_LIMITS`。旧渲染器搬到 `components/renderers/legacy/PiWorkUiLegacyBlock.tsx`，导出 `PiWorkUiLegacyBlock`。导入行本身就写着「我在用 legacy 的东西」。
- **`lib/shared/pi-work-ui.ts` 只剩跨两条路径共享的东西**：`PI_WORK_UI_REPLY_MARKER` 与两个回复组装函数（新卡片的表单提交同样以 `[pi-work-ui reply]` 开头的普通用户消息回传），以及旧提示块 `PI_WORK_UI_SYSTEM_PROMPT_BLOCK`（随提示词迁移一起退役）。共享的东西不叫 legacy，因为它还没死。
- **两个测试文件跟着切**：`tests/unit/pi-work-ui-legacy.test.ts` 只装旧解析器的断言，语句原样保留；`tests/unit/pi-work-ui.test.ts` 只剩回复组装与提示注入。
- **新路径零引用是硬约束，靠检索守**：`pi-work-ui-catalog`、validate、`OpenUiCard`、`pi-work-ui-tool-types` 不 import 旧模块。改动后一条 `grep pi-work-ui-legacy` 就能验收。

## Considered options

- **eslint `no-restricted-imports` 拦死旧路径**。比命名更硬，但要在配置里维护一份路径名单，而每条新 import 的报错文本都得解释「为什么」。命名先做，真出现误引用再加规则不迟。
- **写注释标 legacy**。被 ADR-0040 禁止，且注释会随重构漂走。
- **直接删旧解析器与渲染器**。历史会话里的围栏块会变成一块空白或原始 JSON。spec 明确不做迁移，因此不能删。

## Consequences

- 旧渲染行为一个字节没变，唯一变化是文件名、导出名与所在目录。
- 旧类型名长了四个字母。写旧测试时比原来难读一点，但这正是标记要的摩擦。
- 06 迁移提示词后，`PI_WORK_UI_SYSTEM_PROMPT_BLOCK` 与 `system-prompt-i18n` 里的对应译文可以一起删，legacy 文件不受影响。
