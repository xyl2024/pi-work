# stdio 连接走官方 SDK 传输，空闲即回收，超时经环境变量注入

本地（stdio）服务器的连接与生命周期（ticket 04）：spawn 子进程完成握手、空闲自动断开、连接失败就地展示。

**我们决定**：

- **本地连接用官方 `StdioClientTransport`，env 用 SDK 的 `getDefaultEnvironment()` 合入用户配置的 env，不整体继承 pi-work 进程环境。** 子进程默认继承的是过滤后的安全环境（PATH/HOME 等），与 Claude Desktop 的做法一致；用户的 env 以覆盖方式叠加。整体继承会把 pi-work 进程的全部变量（含可能的凭据）漏进用户配置的任意命令里。
- **空闲超时只作用于 stdio 连接，默认 5 分钟，任何一次工具列表读取都重置计时器。** 超时的动机是回收子进程避免僵尸堆积（spec 用户故事 13）；远程连接没有子进程，挂一个超时只会误伤慢服务，收益不存在。计时器在连接管理器内实现，断开走既有的 disconnect 路径，状态与工具列表清理规则（ADR-0087）自动生效。
- **超时值经 `PI_WORK_MCP_IDLE_TIMEOUT_MS` 注入，读取发生在每次连接时而非模块加载时。** 生产默认 5 分钟；测试经 tests/config.ts 向隔离实例注入短超时（8 秒，放宽到能覆盖 dev 模式首次路由编译），使空闲断开能作为接缝 A 上的外部可观察行为被断言（状态 API 变 false、tools 409），而不必摸计时器内部。
- **测试夹具是真实 stdio MCP server（官方 SDK server 端，仅 initialize / tools/list / tools/call，两个注册工具），由被测连接 spawn；子进程回收用 exit-marker 文件断言。** 与 ADR-0087 的远程夹具同理：mock 传输测不到协议与真实 spawn。子进程退出无法从 HTTP API 观察，夹具在 `process.on("exit")` 写一个由测试经 env 传入的 marker 文件，这是不引入进程内断言的最小可观察窗口。
- **接口测试实例端口经 `PI_WORK_TEST_PORT` 覆盖到非默认端口（30173）。** 并行 worktree 共享 30143 与 `~/.pi-work-dev`，`mcp.json` 竞态沿用 ADR-0087 的「server not found 即整体重试」消化，互不抢端口。

## Considered options

- **空闲超时也覆盖远程连接**：无子进程可回收，慢服务会被误断。不做。
- **连接失败后保留 state.error 之外再自动重试**：错误信息会变得不可信，资源空耗。不做，与 ADR-0087 的手动重连一致。
- **夹具 mock StdioClientTransport**：测到的是 mock 而不是协议。不做。
- **在进程内直接断言计时器被清理**：实现耦合。不做，只断言状态 API 与 marker 文件。
