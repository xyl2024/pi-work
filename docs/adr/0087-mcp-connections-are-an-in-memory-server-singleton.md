# MCP 连接是服务端内存单例，保存即断开且永不自动重连

MCP 主视图的连接能力（ticket 03）：connect / disconnect / 工具浏览。三个取舍如下。

**我们决定**：

- **连接管理器是服务端进程内的内存单例，经 globalThis 持有。** 连接状态（client、tools、错误）天生是进程态：没有多进程共享的需求，重启 pi-work 后「未连接」就是正确状态，不持久化反而免掉重启后的僵尸状态。挂到 globalThis 上是因为 Next.js dev 把每个 route 编译成独立 bundle，模块级 Map 在 connect route 与 tools route 之间不是同一实例；`Symbol.for` 键 + globalThis 是跨 bundle 共享进程态的最小手段，与 Next 生态的通行做法一致。
- **连接由用户手动触发，失败信息原样返回给详情页；保存已连接服务器的配置立即断开且不自动重连。** 配置可能已经被改坏，自动重连会把「一次错误的编辑」变成「一个一直在后台重试的连接」；让用户下一次手动连接时第一眼看到错误，错误才回到它该在的位置。断开同时清空该服务器的工具列表，杜绝把旧工具列表当成活能力（spec 用户故事 14）。
- **连接类测试的夹具是真实 HTTP MCP server（官方 SDK server 端，Streamable HTTP，仅 initialize / tools/list），而不是 mock 传输层。** 接缝 A 的价值在「从 HTTP API 一路打到真实协议」：mock 掉 transport 只能证明「代码调用了我们 mock 的东西」。夹具极小（两个注册工具），协议握手、鉴权 header 拼装、工具列表解析全部真实发生。测试间共享 `mcp.json` 的并行竞态（各测试文件 beforeEach 清文件）用「server not found 即整体重试」消化，不为此引入文件锁。

## Considered options

- **连接状态持久化**：重启后要么丢状态要么自动重连，后者与上一条冲突；不持久化是唯一自洽的形态。不做。
- **连接失败自动重试**：错误被推后、资源被空耗，第一版连接没有空闲超时，重试只会积累僵尸连接。不做。
- **mock StreamableHTTPClientTransport 做接口测试**：测到的是 mock 而不是协议，接缝 A 的意义被掏空。不做。
