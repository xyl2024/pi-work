# 代码格式由工具决定，不再由手排决定

全仓 1583 个 `ts/tsx` 文件、23 万行一直是「agent 手排」的：约定在 `AGENTS.md` 里只写了「不写注释」，缩进、引号、换行全靠每次编辑的自律。结果是大体整齐、局部持续漂移——用 `prettier --check --print-width 120` 量了一次，**908 个文件**与工具排版不一致（约 1.8 万行两侧各改一遍），而且两个方向都有：有的函数签名被手拆成三行（120 列内本可一行），有的 `import` 或链式调用被压成一行（超出 120 列）。同一份文件被不同轮的编辑重排，diff 里混进大量与改动无关的行。

**我们决定**格式由 Prettier 决定：

- **Prettier 3，`printWidth: 120`**，`trailingComma: "all"`、`arrowParens: "always"`，其余取默认。90 / 100 / 110 / 120 都试过，120 与现有风格的差异最小（911 文件 vs 1094 / 960 / 899）。
- **范围为 `ts/tsx/css`。** `bin/*.js`、`scripts/*.mjs` 暂不进范围；`*.md` 明确不进范围——ADR、skills、`GLOSSARY.md` 的表格与断行是手写的，重排收益低、噪音大。
- **生成物与数据不进范围**（`.prettierignore`）：`lib/client/file-icon-map.ts` 与 `lib/shared/pi-work-ui-catalog/catalog.generated.ts` 由 `scripts/gen-cwd-icon-map.mjs`、`scripts/generate-pi-work-ui-catalog.mjs` 直接 `writeFileSync`，生成器自己不排版；格式化它们等于让下一次重生成把 `format:check` 弄红。`lib/client/grokbot-data.ts` 是一行 36815 字符的坐标数组，格式化会把它摊成两千多行。要让它们进范围，得先让生成器调用 Prettier，那是另一件事。
- **一个 `format` / `format:check` 脚本对，CI 里加一步 `format:check`。** 全仓 check 约 20 秒，和 `eslint .` 同一量级。
- **`pre-commit` 用 `simple-git-hooks` + `lint-staged`，只格式化暂存文件。** agent 经 `edit`/`write` 直接落盘，没有 format-on-save 可用；只写在 `AGENTS.md` 里的规则等于没有执行者（ADR-0040 的老教训）。钩子由 `simple-git-hooks` 的 postinstall 写进 `core.hooksPath`，所以它的 build script 在 `pnpm-workspace.yaml` 的 `allowBuilds` 里显式放行；配置写在 `package.json` 里（一处定义），不产生 `.husky/` 目录树——根目录的 `hooks/` 是 React hooks，再添一个同名的隐目录只会让人读错。单个提交约 1 秒。
- **一次性的全仓 reformat 单独成一个提交**（1088 个文件，+2.3 万 / −1.9 万行），并把它的 hash 写进 `.git-blame-ignore-revs`，`git config blame.ignoreRevsFile .git-blame-ignore-revs` 之后 `git blame` 能跳过这一层。
- **不引入 `eslint-config-prettier`。** `eslint-config-next` 里没有任何风格规则（它只管 hooks、a11y、Next 用法），两套配置不重叠。

## Considered options

- **Biome。** 更快，还能把 lint 一并接过来，但要迁移 `eslint-config-next` 那批 Next 专属规则，收益不值这个风险。
- **只格式化改动过的文件**（`prettier --check $(git diff --name-only)`）。churn 归零，但仓库长期处于半格式化状态，`--check .` 进不了 CI，也就没有「确定性」可言。
- **什么都不加，继续靠约定。** 现状已经做到了单一引号风格、统一缩进，说明约定有效；但手排换行的漂移已经积累到 900 个文件，越往后收越贵。
- **只靠 CI 的 `format:check`，不在本地拦。** 反馈晚一轮：红了要重新提交一次，比本地 1 秒的钩子贵。
- **husky。** 它要在仓库里摊开一层 `.husky/` 脚本，和根目录的 `hooks/` 名字撞车；`simple-git-hooks` 把配置留在 `package.json` 里。
- **在 ESLint 里加 `@stylistic/*`。** 把格式规则塞进一个本来就慢、还要跑全仓的工具；Prettier 只做格式化，出错面小得多。

## Consequences

- 手排换行「按语义留白」的空间没有了：`export function f({\n  a,\n  b,\n}: X)` 这种即使 120 列内放得下也会被合成一行。可读性让位给确定性。
- 格式化会挪动 `// eslint-disable-next-line` 这种**按行生效**的指令。本次 reformat 就让两处失效：`components/files/file-viewer/PdfViewer.tsx`（多行参数与链式调用把 `any` 甩出指令覆盖范围，直接变成 3 个 error）与 `hooks/useTextSelection.ts`（行尾 `// eslint-disable-line` 被挪到下一行）。前者改成给每个 `any` 参数各加一条前置指令，后者去掉了本来只作占位的 `_e` 参数。块级 `/* eslint-disable ... */` 当时也试过，被 `tests/unit/code-comments.test.ts` 拦下了——它的指令白名单只认 `//` 行注释（ADR-0040）。改这类代码时同步跑 `pnpm run lint`。
- `.prettierignore` 是唯一的豁免入口；新增生成物时必须同时加进去，否则每次重生成都会让 CI 红。
- Prettier 的 minor 版本可以改变输出（官方语义如此），所以版本由 lockfile 固定，升级时预期有一次 reformat。
- `AGENTS.md` 与本文必须同时在场：前者告诉 agent「改完跑 format」，后者解释为什么。
- `pre-commit` 只盖住已暂存的文件：agent 改完不提交时它什么也不做，所以 `AGENTS.md` 里那句「跑 `pnpm run format:check`」而不是「等钩子」。`--no-verify` 与直接 push 仍能绕过钩子，CI 的 `format:check` 是最终防线。
- 钩子会改写暂存区：某次提交里可能带上几行你没刻意排的格式，这是预期的。
- `simple-git-hooks` 的 postinstall 是它唯一的执行者，它一旦被 `allowBuilds` 拦下，钩子就静默不存在了——`pnpm install` 输出里出现 `Ignored build scripts` 时要当回事。
