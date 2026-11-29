---
name: pi-work-commit
description: '当用户要求"提交当前改动"、"帮我 commit 一下"、"把这次改动提交了"时使用。'
disable-model-invocation: true
---

# Commit Skill

把当前任务的代码改动整理成一个（或多个）符合项目惯例的 git commit。

## 何时使用

- 用户说"提交一下"、"commit 一下"、"把这次的改动提了"
- 用户说"做一个 commit"但没有指定 message，让 AI 根据本次任务总结

**不要**在没有本次任务改动时主动触发，也不要代替用户自己手动写的 commit。

## 工作流

### 1. 收集变更

```bash
git status
git diff --stat HEAD
```

只关注本次任务产生的改动。如果暂存区或工作区里已经有与本次任务无关的脏改动，**先停下来问用户**，不要自作主张塞进同一个 commit。

### 2. 安全审查

逐文件扫一遍 `git diff HEAD`（只看本次任务改动，不要扫老文件）。命中下列任一项就**停下来向用户报告，不要提交**：

- API key、token、secret、password、private key、ssh key
- 公司/客户内网 IP、内网域名、数据库连接串
- 真实邮箱、电话、姓名等 PII
- `.env*` 或配置文件里出现的真实凭证（如果是"新增 env 配置"这类纯结构改动、且已确认不含真实值，可继续）
- 调试日志/堆栈里夹带的敏感数据

### 3. 拆分判定

遇到以下情况**建议拆分**成多个 commit，先向用户确认拆分方案再继续：

- 多个互不相关的功能点（如"新增 A"+"顺手修了 B 的 bug"）
- 功能代码与无关的重构/格式化/注释清理
- 跨了多个改动区域（例如改动了 `lib/` 和 `components/` 各自独立的两套功能）

判断"是否相关"的标准：脱离 commit message 看，另一组改动是否还能独立解释清楚。能讲清就分；分不清就合并。

拆分方法：先 `git restore --staged <file>` 把要拆出去的文件撤出暂存区，再分批 `git add` + `git commit`。

### 4. 写 commit message

格式：

```
<type>(<scope>): <中文主题>

<可选：中文正文>
<可选：- 要点列表>
<空行>
Co-Authored-By: $PI_MODEL with Pi Work
```

| 字段 | 规则 |
| ---- | ---- |
| `type` | Conventional Commits：`feat` / `fix` / `docs` / `style` / `refactor` / `perf` / `test` / `build` / `ci` / `chore` / `revert` |
| `scope` | 改动所在的模块或区域，中文。无明确范围可省略括号 |
| 主题行 | 中文，祈使句，不加句号。≤ 50 个汉字 / 72 字符 |
| 正文 | 中文，72 字符换行。需要时用 `-` 列表项 |
| Trailer | `Co-Authored-By: $PI_MODEL with Pi Work`，**总是**末尾追加；`$PI_MODEL` 取自环境变量 `PI_MODEL`，不要从其他来源推断 |

通用术语（`feat`、`fix`、`scope` 名、英文 API/库名等）保留英文。

#### 跟项目历史对齐

项目最近 commit 普遍长这样，提交前参考一下风格：

```
feat(右侧按钮列): 新增会话绑定按钮纵向对齐配置

- 在 RightSideBarConfig 中新增 session_bound_alignment 字段（top / bottom / inline），默认 bottom
- RightBarColumn bottom 模式下插入 flex:1 spacer，把会话绑定组推到列底部
- lib/i18n-dict.ts 补 5 条中英词条

Co-Authored-By: agnes-2.5-flash
```

要点：scope 中文；要点列表用 `-`，每条独立成行；以空行分隔正文和 trailer；trailer 末尾没有 `with Pi Work` 时补上。

#### 范例

```
feat(认证): 新增 OAuth 登录功能
fix(购物车): 修复数量更新异常问题
docs(README): 更新安装指南
refactor(右侧按钮列): 提取工具按钮为 useToolButtons hook
```

写完后在心里验证：脱离 diff 看，只看 commit message 也能复述改了什么。

### 5. 提交

> 注：`PI_MODEL` 必须从环境变量 `$PI_MODEL` 获取（如 `PI_MODEL=MiniMax-M3`）。不要让用户口头报、不要从 `git config user.*` / 其他 env / 提交历史里推断。**环境变量为空或未设置时**，停下来问用户当前模型名，再继续；不要瞎编。

```bash
git add <files>             # 只 stage 本次任务相关的文件，绝不用 git add -A
git commit -m "主题" -m "正文可选" -m "Co-Authored-By: $PI_MODEL with Pi Work"
```

提交到**当前分支**，不切分支、不创建分支。除非用户明确要求，否则不要 `git push`、不要开 PR。

### 7. 反馈用户

提交完成后，向用户反馈。

#### 1、使用工具 celebrate 庆祝一下。


#### 2、写一段 Summary 给用户

选择能让关键点清晰的最小视图。

- 将逻辑或算法展示为伪代码：

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- 将运行时控制流展示为调用树：

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- 将 UI 结构展示为组件树，包括重要的状态和模块边界：

```text
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- 将文件职责或大范围重构展示为浅层文件树：

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- 使用 Mermaid 展示组件交互、控制流或数据流：

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- 当要点在于"什么发生了变化"、而周围形状已经存在时，使用 `diff`。让 diff 的形状匹配主题。

对于组件改动：

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

对于文件布局改动：

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

对于调用树或调用栈改动：

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

对于状态或控制流改动：

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- 当大部分内容都是新的、省略上下文会掩盖归属或顺序、或者用户需要一个可复制的目标形状时，展示整块内容：

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1);
  return `use the ${skillName} skill`;
}
```

##### Guidance

将每个可视化放在它所支撑的简短文本旁边。只保留回答用户当前问题或解决当前讨论点所需选项所必需的调用、文件、props、状态和边界。

你可以使用其中一种，也可以使用几种，但不太可能全部用到。运用你的判断力，不要淹没用户。

