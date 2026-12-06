# ADR-0118: 升级参数读入宽容，只把「没指定目标」当成没升级

Date: 2026-12

## 状态

Accepted。补充 ADR-0107，不改变「一次性升级」的语义。

## 背景

最近 10 个会话里，`bash` 因沙箱参数校验失败 11 次，全部是模型这一侧的词表问题：

- 9 次把 `sandbox_permissions` 填成别的 harness 的权限模式词（`use_default`、`require_escalated`、`acceptEdits`），撞上「必须是 workspace-write 或 full-access」。
- 2 次 `sandbox_permissions: "use_null"` 配 `justification: null`，被判成「两个参数必须一起传」，而模型的本意是「这次不升级」。

校验本身没错，错的是它把「字段里出现了占位符」当成「有人在申请升级」。一次失败的代价是一整个 turn，而模型往往会把同一个错值连传好几次。

## 决策

- **读入时归一化，语义不放宽**：`sandbox_permissions` 接受其他 harness 的等价词并映射到两个真实模式——`acceptEdits`/`accept-edits`/`workspace_write` → `workspace-write`；`bypassPermissions`/`danger-full-access`/`full_access`/`require_escalated`/`escalated` → `full-access`。映射后仍要用户审批，所以更宽的目标依旧要人点头。
- **没有目标模式就是没升级**：`null`、`"null"`、`"undefined"`、`"use_null"`、`"use_default"`、`"default"`、`"none"`、`"session"`、`"inherit"`，以及**只传 justification 没传 `sandbox_permissions`**，一律按会话自己的模式跑，不再整次拒跑。没有目标就无从升级，理由也无处挂靠。
- **仍然硬校验的两条**：目标不是那两个模式（`read-only`、`yolo`、空串、数字、对象）就报参数错；有目标却没有理由也是参数错，因为 ADR-0107 要求把理由写进审批审计。
- **报错必须能照抄修正**：参数错误文本带一段固定形状提示——「两个参数一起传，`sandbox_permissions` 取 workspace-write 或 full-access，`justification` 写一句用户能判断的话，或者两个都别传」。描述里同样明确「只有沙箱拒绝过才升级」。

## 考虑过的方案

- **缺 justification 时自动生成一句**（用命令或 subject 顶上）。失败归零，但审计里会写进一句模型没说过、用户也没看过的话，ADR-0107 的「理由写清为什么」就空了。
- **非法枚举值时静默降级为不升级**。模型以为升级了，实际在会话模式下跑，接着撞权限拒绝再试一次，失败更晚也更难懂。
- **把 `require_escalated` 当作「没说目标」直接拒绝**。它本意就是「这次要出去」，拒绝等于把一次正常请求判成语法错；映射到 `full-access` 后用户仍可拒。

## 后果

- 失败只剩两种情况：目标词不是那两个模式、或忘了写理由——两者都带可抄的修正模板。
- 别名表是维护负担：别家 harness 改词表时不会通知我们；表只收「无歧义地等于两个模式之一」的词，估猜成本高的（如 `yolo`）继续报错。
- 「只给理由不给目标」从失败变成静默忽略理由，模型若真想升级要靠沙箱拒绝后的重试提示（ADR-0107 的 `SANDBOX_DENIAL_RETRY_HINT`）重新发起。
