# ADR-0078: 命令超时移交后台作业，而不是杀掉

Date: 2026-11

## 状态

Accepted（配合 `.scratch/background-shell-jobs/spec.md` 实现）。

## 背景

`bash` / `powershell` 的 `timeout` 一直只有一种含义：到点杀。SDK 的 local shell operations 在 deadline 触发 `killProcessTree`，tool 层把它变成「Command timed out after N seconds」，已经捕获的输出和退出码一起作废。

这在两类场景下都不对：

- 会结束但很慢的命令（冷构建、全量安装、整套测试）：给了 timeout 就被杀，不给就无限等。
- 用户点停止和命令超时：两件不同的事共用同一条「杀掉」路径，agent 无法表达「我不等了，但让它跑完」。

约束：超时逻辑不在 tool 层，而在可插拔的 operations（`exec` 的 `timeout` 选项）里，pi-work 已经通过自定义工具覆盖了 `bash` / `powershell`。

## 决策

- **`timeout` 的含义改为「同步等待上限」**，到点把命令移交为后台作业，绝不杀。默认 120 秒。
- **移交只发生在 operations 层**：到点不调 `killProcessTree`，把子进程登记进作业表并继续转发输出，`exec` 以 `124`（`timeout(1)` 惯例）resolve，作为内部「已移交」标记。
- **工具结果经过一层包装**：SDK 定义负责输出累积、截断、流式更新；包装只识别「本次发生过移交」，把结果降级为非错误并追加一句作业 id 与下一步。
- **后台作业按会话私有、内存态**：会话内递增 `job-N`、单会话上限 8、退出后保留 10 分钟、输出全量落临时文件、按未读游标读增量。
- **新工具 `wait_command`**：事件驱动等待 + `wait_ms` 竞速（默认 900000、上限 3600000）、增量输出、可选 `cancel`（`SIGTERM` → 5 秒后 `SIGKILL`，杀整棵树）。
- **abort 语义不变**：用户点停止仍立刻杀当前命令；会话被显式删除时杀掉其名下后台作业；空闲销毁与服务退出不杀。

## 后果

- 不传 `timeout` 的命令从此最多同步等 120 秒，长命令自动转入后台。agent 必须能读懂「移交」文本，否则会把异步结果误当成失败——工具描述、`promptGuidelines`、卡片展示都随之更新。
- 服务端开始持有「用户可见的后台进程」：这是本仓库第一次有进程所有权登记。泄漏面（进程、临时文件、定时器）需要靠上限、保留时长与 `unref` 定时器兜住，而不是靠统一回收。
- 跨 `pi-work` 重启不恢复作业：子进程仍在跑，但作业表是内存态，重启后它们既不可见也不可 poll。这是有意为之，恢复一个查不到状态的壳比丢掉更糟。
- 上游 SDK 若改变 `BashOperations` 的 `exec` 契约或 timeout 语义，需要按本 ADR 重新对齐。
