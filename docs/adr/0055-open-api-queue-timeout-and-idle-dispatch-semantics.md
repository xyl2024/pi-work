# ADR-0055: Open API 队列超时固定值与空闲派发/查询语义

日期：2026-11-15

## 背景

review 中暴露了三处 spec 落地时的语义张力：

1. 队列超时曾提供 `PI_WORK_OPEN_API_QUEUE_TIMEOUT_MS` 环境变量覆写，超出第一版拍板范围（spec 明确 10 分钟是拍板值，「后续可参数化」）。
2. 空闲分支 `dispatchPrompt` 异常被 try/catch 静默吞掉，请求仍返回 `202 {dispatched:"prompt"}`，外部调用方无从得知任务没发出去。
3. `GET /status` 与 `POST /abort` 走了 `ensureSession`，会为从未开启过会话的 cwd 启动 agent、写 `open-api-sessions.json`——而 spec 说懒创建只发生在「首次**触发**」。

## 决策

- 队列超时固定为常量 `QUEUE_TIMEOUT_MS = 10 * 60 * 1000`，删掉环境变量覆写。测试通过 `handleOpenApiPrompt` 的可选 `options.queueTimeoutMs` 注入短超时（生产默认走常量），而不是靠全局环境变量。
- 空闲分支 `dispatchPrompt` 失败返回 `500 {error:"dispatch_failed"}`，不再返回假的 202。`RpcOpenApiSession.dispatchPrompt` 不再吞异常。注意这仍是「同步 send 失败才可见」：202 之后的运行期失败只能靠 status 的 `lastAssistantMessage.error` 观察，本接口不承诺投递成功。
- `OpenApiSessionPort` 拆出 `findSession(cwd)`（只查映射表 + 存活 RPC 会话，绝不启动 agent、绝不写盘）：`GET /status` 对无会话 cwd 返回固定空闲快照，`POST /abort` 返回 `{aborted:false}`，两者都不创建会话。只有 `POST /prompt` 走 `ensureSession`（懒创建）。
- `waitTurnEnd` 保留 200ms 轮询而不是改事件驱动：排队的 hold 需要一个跨会话、可带 deadline 的等待原语；改事件驱动要么侵入 rpc-manager 的事件协议，要么给每个排队请求挂一套订阅/反订阅，复杂度不划算，200ms 的延迟对「10 分钟上限」的排队语义无关痛痒。

## 取舍

- 「202 立即返回」与「排队请求持有连接直到派发或超时」之间存在语义张力：202 本意是异步接受，但排队分支实际是长挂起响应。保持现状的原因是排队分支的响应语义仍然是「派发结果」，调用方拿到 202 follow_up 才能确信入队任务真的发出了；若改成「排队也立即 202、派发结果只看 status」，调用方就失去了排队任务被超时丢弃的明确信号，需要自己轮询猜。第一版保留长挂起。
- 撤掉环境变量意味着运维不能不改代码就调超时。接受：spec 已拍板 10 分钟，参数化属于后续需求，提前留覆写口子是 scope creep 且绕开了 ADR 记录决策的路径。
- `status`/`abort` 对「曾开启但进程已死」的 cwd 返回空闲/`aborted:false`，不会为了查询而重启 agent 重放会话文件；重启由下一次 `prompt` 触发。
