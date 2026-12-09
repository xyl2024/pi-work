# Pi 依赖升级指南

## 用户配置迁移

这一节记录「升级后用户手上的配置文件要怎么办」。

### `dangerous_patterns` 整块消失

危险命令规则表已删除（ADR-0105）。旧 `~/.pi-work/config.yaml` 里的这段配置**不再被读取，但也不会报错**——保留它、继续留在文件里都没关系，只是完全不起作用；下次任何设置页保存会用新配置覆盖整份文件，这段就自然消失了。

```yaml
# 已经没有意义，可以删掉
dangerous_patterns:
  rules: []
  timeout_ms: 300000
  full_access_by_default: true
```

三件事接替了它：

- **规则与超时** → 沙箱模式（只读 / 可写当前项目 / 完全访问）+ 审批策略（`ask` / `never`）。能不能跑由「这次要写动的路径在不在可写根内」回答，不再由命令正则回答。
- **`full_access_by_default`** → 新键 `new_session_sandbox: { mode, approval }`（设置页「Agent › 新会话权限」，见 ADR-0121）。不配时新建会话仍从「可写当前项目 + 询问」开始；它只决定新会话的起点，不改已开会话、子代理、定时任务的权限。
- **自保护**（`pkill node`、`kill $PPID`、`fuser -k <本服务端口>`、`shutdown`）仍不可配，任何模式下都硬拦。它不读也不认这份配置。

## 版本策略

- **精确锁定版本**（见 `package.json`），不使用 `^` / `~` 范围。
- 升级是有意识的决策，不会因为 `pnpm install` 意外浮到新版本。
- `typebox` 也是精确锁定的：它与 `@earendil-works/pi-coding-agent` 内部使用的版本必须一致（工具的 schema 类型要在同一个包里实例化），升级 pi 时一并核对。
- 所有 pi 开头的包升级时保持同一版本号 — 它们是 monorepo，版本号同步发布。

## 升级前

1. 查阅 [pi releases](https://github.com/earendil-works/pi/releases)，看 release notes 中的 breaking changes。
2. 关注和本项目直接相关的部分：session 文件格式、RPC 接口、ToolCall 结构等。

查 release notes 和 commit / 文件 diff 用 `gh`：

```bash
# release notes
gh release view v0.78.1 --repo earendil-works/pi

# commit 列表 + 文件改动
gh api "repos/earendil-works/pi/compare/v0.78.0...v0.78.1" --paginate
```

## 升级步骤

```bash
# 1. 安装新版本（精确锁定）
pnpm add @earendil-works/pi-ai@<version> \
          @earendil-works/pi-coding-agent@<version> \
          --save-exact
# 若 pi-coding-agent 的 typebox 依赖也变了，同步更新（见“版本策略”）
pnpm add typebox@<version> --save-exact

# 2. typecheck
node_modules/.bin/tsc --noEmit

# 3. lint
pnpm run lint   # = eslint . — the `next lint` subcommand was removed in Next 16

# 4. 手动冒烟测试
pnpm run dev  # http://localhost:30141
```

## 冒烟测试检查项

- [ ] 新建 session 并发送消息
- [ ] 消息流式显示正常
- [ ] In-session 分支切换（Continue 按钮 / BranchNavigator）
- [ ] 文件查看器正常
- [ ] Session sidebar 展示正常

## 回滚

如果升级后出现兼容性问题，回滚到上一个已知正常版本：

```bash
pnpm add @earendil-works/pi-ai@<last-good-version> \
          @earendil-works/pi-coding-agent@<last-good-version> \
          --save-exact
```

因为只改了 `node_modules` 和 `package.json`/`pnpm-lock.yaml`，回滚零副作用。

## 关注的风险点

| 耦合点 | 说明 |
|---|---|
| `.jsonl` session 文件格式 | pi 升级可能改字段名/结构，`lib/normalize.ts` 的规范化逻辑可能失效 |
| provider 上报的 usage 口径 | token-audit 与上下文构成锚定 provider 总量（ADR-0005）；1.5.1 起 Anthropic message threads 默认开，请求只带新消息，`usage.input` 可能不再等于整段上下文 |
| `cacheWarming` 默认值 | 1.5.1 起默认 `"idle"`，turn 结束后仍会后台续热缓存（花钱、产生审计行）；需要旧行为就在 settings.json 里显式写 `"streaming"` |
| ToolCall 格式 | `normalizeToolCalls()` 处理 `{id,name,arguments}` ↔ `{toolCallId,toolName,input}` 映射 |
| `AgentSession` RPC 方法 | `rpc-manager.ts` 调用的 `session.prompt()` 等 |
| 命令交给 shell 的方式 | 1.8.0 起 `getShellConfig()` 会返回 `commandTransport: "env"`（Windows Git Bash：命令走 `SHELL_COMMAND_ENV_VAR` 而不是 `args`）。`background-shell-jobs.ts` 必须实现这条路径，否则 Windows 上的命令只会拿到空 argv |
| `SessionManager.open(path)` 的 sessionDir | 1.8.0 起不传 `sessionDir` 时，`/new`、`/fork`、`/clone` 落在「会话 cwd 的默认目录」而非「打开文件所在目录」。pi-work 只读打开会话文件，且只认 `<agentDir>/sessions`，不受影响 |
| 设置项改名 | 1.6.1 用 `notices.*` 取代 `showCacheMissNotices`（`SettingsManager.getNotices()/setNotice()`）；1.7.0 删掉 `enableInstallTelemetry` 与 `PI_TELEMETRY`。pi-work 未引用这些 API，设置页也没有对应开关 |
| `parentSession` header | 影响 sidebar 树展示 |

## 历史版本记录

| 版本 | 日期 | 备注 |
|---|---|---|
| 0.75.5 | — | 初始版本 |
| 0.78.0 | 2026-03-26 | 升级，验证通过 |
| 1.5.0 | 2026-11-02 | 升级，验证通过 |
| 1.5.2 | 2026-11-14 | 升级，typecheck/lint 通过；Anthropic threads 与 cacheWarming 新默认值待冒烟 |
| 1.8.0 | 2026-12-09 | 升级，typecheck/lint 通过；适配 shell `commandTransport: "env"`，typebox 仍为 1.3.27 |
