# Tests

自动化测试架子（Vitest）：

| 层 | 框架 | 位置 | 运行 |
|---|---|---|---|
| 接口 / 单元 | Vitest | `tests/unit/**/*.test.ts` | `pnpm test` |

`tests/unit/` 下有几类测试：

- **接口测试**：用 `tests/unit/helpers.ts` 的 `api()` 打隔离实例的 HTTP 接口，
  如 `api-smoke.test.ts`、`settings.test.ts`。
- **纯单元测试**：直接 import `lib/shared` 等纯模块，不发请求、不用 cookie，
  如 `panel-tabs.test.ts`、`subagent-profiles.test.ts`。
  只要纯单元测试时跑 `pnpm run test:hermetic`：不启动隔离实例，排除全部接口测试，
  结果应为全绿；并行 worktree 子代理默认用这条，不要为验证改动去抢 30143 端口。
  `code-comments.test.ts` 是另一处源码守卫：用 TS 解析器把字符串 / 模板 / 正则 / JSX 文本抹平后
  再找注释语法，模板里形如 CSS 的片段与 `.css` 文件另外扫块注释；除 `eslint-disable`、`@ts-*`、
  `@vitest-environment`、`/** @type */` 这类工具指令外，全仓不许有注释（ADR-0040，样式约束见 ADR-0041）；
  守卫不扫自身文件，夹具里的注释语法字符串不必绕着写。
  `native-tooltip.test.ts` 是另一处源码守卫：内建元素上的 `title` 属性（原生 tooltip）一律不许，
  悬浮文字只走 `components/ui/Tooltip`，`<iframe title>` 才是例外（ADR-0119）。
  `adr-numbers.test.ts` 校验 `docs/adr/` 的编号：文件名唯一、从 `0001` 连续、标题里的 `# ADR-NNNN:`
  与文件编号一致。并行 worktree 各自取最大号加一必撞号，撞红就是它。
  `status-stream-no-polling.test.ts` 是状态推送迁移的源码守卫：已迁移数据的路径上不许留 `setInterval` /
  `setTimeout`，`document.hidden` 与 `visibilitychange` 只许出现在拥有它们的三个文件里，只为轮询存在的旧端点
  与调度器节奏模块必须已删除（ADR-0157）。
- **client 模块契约测试**：直接 import `lib/client` 里的无渲染 module，用假 adapter
  驱动它的 external interface，如 `panel-view-store.test.ts` 驱动
  `createPanelViewStore` 的页栈、保活 / 释放、加载策略与关闭确认。这类测试不渲染
  React、不依赖 DOM；即使 module 源文件 import 了 `useSyncExternalStore`，测试也只调用
  `open` / `setVisible` / `openPage` / `release` 这类非 hook 接口。这类 seam 由 ADR-0024
  明确认可，新增面板生命周期契约测试照此办理，不要回头去测五个面板的页栈拷贝。
- **React 组件渲染测试**：文件头写 `// @vitest-environment jsdom`，用
  `renderToStaticMarkup`（`react-dom/server`）断言输出 HTML，或需要交互 / effect 时用
  `createRoot` + `act` 驱动，如 `ask-user-questions-card.test.ts`、`openui-card.test.ts`。
  断言只落在用户看得见的文本、控件与 `data-*` 状态属性上，不测组件内部状态。
- **服务端模块测试**：直接 import 服务端模块本身，用真实的 `Request` /
  `NextRequest` 驱动它，如 `auth-proxy.test.ts`（`proxy.ts`、三个 auth session
  route handler 与 `lib/server/auth.ts`）。断言只落在外部行为（状态码、响应体、
  重定向目标），不 mock 依赖袋、不断言内部调用次数。

## 挂起定位

全量跑满时间上限却不报是哪个文件时，用 `pnpm run test:locate`：它按 vitest 的 shard 算法取同一批文件，
逐个加超时跑，超时就二分，最后打印挂住的文件（单独每半都正常、只有合起来才挂时打印整个组合）。
`--shard=9/16` 复现指定分片，`--timeout=<毫秒>` 改单次上限（默认 90000），`--with-instance` 带上隔离实例，
`--list` 只列文件。

## 回放评测

`tests/replay/**/*.replay.ts` 是整理的两条回放（校订、收敛），不进 `pnpm test` / `test:hermetic` 的必跑集，
用 `pnpm test:replay` 显式跑（`vitest.replay.config.ts`，不启隔离实例）。夹具自造会话记录与笔记，
共享工具在 `tests/replay/support/`，设计取舍见 ADR-0130。

## 隔离原则（红线）

测试只针对隔离实例（`pnpm run dev:isolated`，端口 30143，数据根 `~/.pi-work-dev`），
绝不接触生产实例和真实 `~/.pi` / `~/.pi-work` 数据。数据之外，**构建产物也完全隔离**：
`next.config.ts` 支持 `NEXT_DIST_DIR` 环境变量，测试实例构建到 `.next-test/`，
`dev:isolated` 构建到 `.next-isolated/`，生产实例正在使用的 `.next/` 永远不会被写入。

- **接口测试**：`tests/global-setup.ts` 先探测 `TEST_BASE_URL`（默认 30143）：
  已在运行则直接复用（测试结束后保持运行）；没在运行则自动启动
  `scripts/dev-isolated.mjs`，等待就绪后跑测试，结束时自动停掉。
- **纯单元测试**不访问实例，但 `vitest.config.ts` 的 `globalSetup` 对所有
  `tests/unit/**` 生效，所以 `pnpm test` 仍会先确保隔离实例可用（不会跳过）。
  只跑进程内服务端模块测试时，用 `PI_WORK_TEST_SKIP_INSTANCE=1` 显式跳过这步
  （例如 `PI_WORK_TEST_SKIP_INSTANCE=1 node_modules/.bin/vitest run tests/unit/<file>.test.ts`），
  避免为了不碰网络的测试启动服务。
- 端口/地址冲突时可用 `PI_WORK_TEST_BASE_URL` 覆盖。
- **不测试生产环境**：不存在生产形态的测试路径，`tests/global-setup.ts` 只以
  `next dev` 启动隔离实例，没有 `next build` / `next start`，也没有
  `PI_WORK_TEST_PROD` 之类的开关。要验证生产形态请人工部署后手动验证，
  不要把它接回测试架子。

## 写新测试

- 接口测试：参考 `tests/unit/api-smoke.test.ts`，直接 `fetch(TEST_BASE_URL) + API 路径`。
- 纯单元测试：参考 `tests/unit/panel-tabs.test.ts`，直接 import 被测模块断言纯函数行为；
  放在 `lib/shared` 的逻辑必须能在无 React / DOM / 服务端依赖下被这样测试。
- 旧的 `scripts/test-*.ts` 脚本保留不动，后续按需迁移到本框架。
