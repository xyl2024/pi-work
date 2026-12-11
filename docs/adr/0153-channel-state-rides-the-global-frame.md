# 频道状态与活动搭上 global 帧，跨进程写入靠兜底轮询覆盖

频道的三处定时拉取曾经各算各的账：活动流 3.5 秒打一次 `/api/channels/{id}/activity`，详情页 5 秒打一次 `/api/channels/{id}/wechat/status`，状态栏的已连接频道数跟着 5 秒的 `/api/status-bar` 走。这三份数据的写入点都在本进程：`pushActivity` 写活动表，`updateChannel` 写频道表，wechat worker 每次轮询写 `channel_worker_state`，`registerWorker` / `startChannel` / `stopChannel` 改的是进程内 worker 注册表。既然写入点就在手边，就让它们在写库之后说一声，界面不再按秒数问。

**载荷进 `global` 帧，不新开主题。** `StatusFrame` 只有 `global` / `session` / `cwd` 三种外形，加一种类型要把 `STATUS_FRAME_TYPES`、联合类型、`decodeStatusFrame`、客户端 store 的分发、端点参数五处同时改一遍，而换来的是「一个页面的活动列表」。`global` 帧本来就随着调度器与 token 库的变动在推，频道只是往里多放几个字段：

```ts
interface GlobalChannels {
  connected: number;
  live: { id, monitorRunning, workspaceAvailable, health, activity }[];
}
```

频道数、worker 是否在跑、health、workspace 可用性、活动尾巴是同一件事的五个面——同一个 worker 的每一次轮询会同时改变其中三项，拆成两个主题只会让一次写入触发两帧。

**代价是帧大小，所以给活动列表上了两道上限。** 每个频道最多 50 条（活动流界面上本来也只显示这么多），整帧最多 200 条，按频道数均分：`min(50, floor(200 / N))`。按时序丢弃更多的频道（也就是「只保留最近活跃的几个频道」）会让冷频道的活动流凭空变空，而客户端区分不了「这个频道没有活动」和「这次没带上」，那比少显示几条更糟。均分让每个频道都有内容，帧大小与频道数无关。频道数上去之后活动变薄是已知的取舍。

**写入点广播的例外只有一处**：`updateChannel` 的 `syncBuf` patch。wechat worker 每次轮询都会写一版同步游标，而 `syncBuf` 不进帧，为它重算整份 `global` 快照纯属噪声。判定写成「patch 里除了 `syncBuf` 还有别的键才广播」，将来帧多带一个频道字段时默认落在「广播」那一侧，忘了改也不会静默停更。

**跨进程破例靠一个慢节拍兜底。** wechat worker 用进程锁选主（ADR-0021 的单实例假设在这里有破例），锁落在别的 pi-work 进程时，本进程的写入点收不到信号。`global` 数据源的 `subscribe` 因此自带一个 30 秒的重读节拍：只在有订阅者时存在，最后一个订阅者离开（或页面隐藏、连接退订）就随 `dispose` 停掉，不为它设计跨进程通道。最坏情况下活动与 health 滞后 30 秒，不会永久停在旧值。`workspaceAvailable` 借 `getAllowedRoots` 的 30 秒缓存，因此目录被删掉的提示同样最坏滞后一个周期。

**详情页保留一次打开时的 HTTP 快照，之后由帧覆盖。** `/api/channels/{id}/wechat/status` 仍返回完整形状（含只有它才有的 `configured` / `accountId` / 凭据里的 `userId`），详情页打开时读一次，之后 health、`monitorRunning`、`workspaceAvailable` 改读帧；动作后（扫码完成、切换 workspace）仍显式重取一次。端点保留到收尾 ticket 统一删除，期间不再有定时器打它。`/api/channels/{id}/activity` 同理：客户端的 `setInterval` 与 `fetchChannelActivity` 一起删掉，端点等收尾。`/api/status-bar` 的 `channels` 字段也还在（状态栏的 5 秒轮询仍要取 git 兜底、会话用量），但界面上显示的频道数已改为 `channels.connected`，字段本身留给收尾删。

## Considered Options

- **新开 `channel:<id>` 主题**：订阅粒度更细，但要加第四种帧类型、改端点主题参数，而活动面板一次只开一个通道，省下的字节远不值一条新协议面。
- **活动流继续短轮询，只把频道数改成推送**：活数据那条验收不成立，且 3.5 秒的后台请求照样按标签页数乘。
- **把全部频道的历史活动都塞进帧**：帧大小随频道数线性增长，多频道用户的每一帧都在为没人看的频道付费。
- **为跨进程写入做真的机制（文件锁状态通知、第二个 SSE 源）**：破例的代价是 30 秒滞后，机制的成本是一整套新的跨进程通道。ADR-0147 已经在这个方向上选了「不为个例设计机制」。

## Consequences

- 每次频道写库换来一次 `global` 快照重算，其中活动部分是每频道一次索引查询；成本与频道数线性，与帧体积无关。
- 活动流与详情页的定时器没了，但客户端多了对 `global` 帧的依赖：推送完全不通时活动流为空、health 停在打开时那一份。断线的表达仍由状态栏既有元素负责（ADR-0147），不为这两处新造提示。
- 详情页的 health 视图（`alive` / `backingOff` / `retryInMs`）下沉成共享纯函数 `channelWorkerHealthView(health, now)`，端点与推送两条路共用一份推导，避免两处口径漂移。
- `/api/channels/{id}/activity` 与 `/api/status-bar` 的 `channels` 字段已无客户端定时调用，留给收尾 ticket 删除。
