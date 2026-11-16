# ADR-0056: 开放接口执行配置的存储、校验与重建时机

Date: 2026-06

## 状态

Accepted

## 背景

开放接口 Amendment（spec「会话执行配置」）要求每个 cwd 的开放接口会话可配置 model / tools / permissionMode / thinkingLevel，语义与定时任务同款。此前（ADR 0025 沿用）开放接口会话固定最高放行权限 + 会话默认参数。

## 决策

- **校验同源**：字段校验收敛在 `lib/server/scheduler/store.ts` 新导出的 `validateExecutionConfig`，开放接口凭证层直接复用，不复制校验逻辑；凭证层只追加一处 scheduler 没有的约束——thinkingLevel 必须落在 pi 的思考档位集合（off…max），因为 scheduler store 只做 optional-string 校验、由 UI 限制取值，而开放接口的值直接传进 `startRpcSession`，必须在服务端兜住。
- **存储**：配置作为 `executionConfig` 字段存进既有 `open-api-tokens.json` 侧车条目（与 token/enabled 同文件），复用 `json-sidecar`，不新增侧车文件。缺省条目（token 尚未启用）也能保存配置。
- **model 两字段齐全才生效**：只给 provider 或只给 modelId 一律 400（配置表单语义：要么都填要么都不填），而不是静默忽略半截配置。
- **permissionMode 缺省 `full_access`**：与 scheduler 的缺省（auto_deny）刻意不同——无人值守会话保持既有默认，由用户显式降级；`validateExecutionConfig` 返回 null 表示未指定，由调用方决定缺省值。
- **tools 未指定 = 继承会话默认**：传 `undefined` 给 `startRpcSession`（沿用 cwd 工具选择解析），与 scheduler runner 的 `toolNames ?? "all"` 不同：开放接口的持久会话与用户手动会话行为对齐，而不是调度任务的「全部工具」。
- **重建而非热更新**：保存配置且配置发生变化时终止该 cwd 的开放接口专属会话（经 `open-api-sessions.json` 映射找到 wrapper 并 destroy）；下次触发经 `ensureSession` 重开。重开时保留既有 session file（上下文延续是开放接口的核心卖点），新配置在 `startRpcSession` options 里生效（model / thinkingLevel / allowedToolNames / permissionMode 均是既有启动参数，无新 seam）。配置不变则不终止、不重开，复用行为与此前一致。
- **管理路由**：不新增路由，扩展 `POST /api/open-api-credential` 的 `saveConfig` action 与 GET 响应体，cookie 轨道不变；校验失败以 `SchedulerValidationError` 的 message 返回 400。

## 后果

- 修改 model/thinking 的生效路径只有一条（重建时注入启动参数），不存在热更新分支。
- `validateExecutionConfig` 是 scheduler store 的公共导出，scheduler 自身行为不变（permissionMode 返回 null 交调用方兜底）。
- 会话被终止时正在跑的 turn 会被打断；管理路由保存配置属于显式管理动作，接受该代价（UI 保存时明示）。
