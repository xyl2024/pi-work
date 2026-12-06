---
name: github-discover
description: 用 gh CLI 搜索 GitHub 仓库、抓 GitHub Trending 热榜、查看单个仓库详情。当用户说「找个／有没有推荐的／有什么好用的 XX 库或工具」「GitHub 上有没有 XX 的项目」「有没有 XX 的开源替代方案或竞品」「星标最多／最火的 XX 项目」「最近有什么热门开源项目」「看看 trending」，或贴出 github.com/owner/repo 链接想知道它是什么、README 讲了什么、还维不维护、上次更新是什么时候时使用。只针对仓库本身；issue/PR 搜索、git clone、写爬虫不在范围内。
disable-model-invocation: true
---

# GitHub 项目发现

## 0. 前置检查

**先跑完这一段再跑任何搜索命令**：`gh ... | jq ...` 这种管道会把 `command not found` 吞掉，变成“0 个结果”。

```bash
gh --version   >/dev/null 2>&1 || echo "没装 gh"
jq --version   >/dev/null 2>&1 || echo "没装 jq（可改用 gh 自带的 --jq）"
perl -v        >/dev/null 2>&1 || echo "没装 perl（第 2 节 trending 需要）"
gh auth status >/dev/null 2>&1 || echo "gh 未认证"
```

`gh` 必须认证过才能用 —— 未认证时所有命令以 `please run: gh auth login` + exit 4 失败，不存在“匿名也能用只是慢”。没认证时把结论告诉用户，让用户自己执行 `gh auth login`（交互式，**不要**替用户跑，会挂住），或在环境里给 `GH_TOKEN=<token>`（只需读 public 仓库，classic PAT 不勾任何 scope 即可）。报 `HTTP 401: Bad credentials` 是 token 失效，让用户重新生成，别当网络问题重试。

安装指引（不要自己 sudo 装，让用户来）：

- macOS：`brew install gh jq`
- Debian/Ubuntu（照官方 <https://github.com/cli/cli/blob/trunk/docs/install_linux.md>）：
  ```bash
  sudo mkdir -p -m 755 /etc/apt/keyrings
  wget -qO- https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    | sudo tee /etc/apt/keyrings/githubcli-archive-keyring.gpg >/dev/null
  sudo chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    | sudo tee /etc/apt/sources.list.d/github-cli.list >/dev/null
  sudo apt update && sudo apt install -y gh jq
  ```
- Windows：`winget install --id GitHub.cli` 和 `winget install jqlang.jq`（trending 脚本需要 bash，原生 Windows 用 WSL/Git Bash）

**配额分两种**：搜索接口（`gh search`）30 次/分钟，连续查多个要 `sleep 6`；core 接口（`gh repo view`、`gh api repos/...`、trending 的 `gh api`）5000 次/小时，不用等。`gh api rate_limit` 一次看全。

## 1. 关键词搜仓库

```bash
gh search repos "关键词" \
  --language python --stars ">=1000" --sort stars --limit 10 \
  --json fullName,stargazersCount,language,forksCount,description,updatedAt,url \
| jq -r 'to_entries[] | "\(.key+1). \(.value.fullName)  ★\(.value.stargazersCount) · fork \(.value.forksCount) · \(.value.language // "-") · 更新 \(.value.updatedAt[:10])\n    \(.value.description // "(无描述)")\n    \(.value.url)"'
```

没装 jq 时把 `| jq -r '...'` 换成 gh 自带的 `--jq ".[] | .fullName"`（核心逻辑一样，只是不能做多行排版）。

- 关键：`--stars ">=1000"` 必须带比较符且**不带空格**，写 `--stars 1000` 是精确等于 1000，基本搜不到东西。
- 常用过滤：`--language`、`--topic`（可重复，多个 topic 是 AND）、`--owner`、`--created ">2025-01-01"`、`--updated ">2025-06-01"`、`--license mit`、`--include-forks only`、`--match name,description`。默认已排除 fork 和归档。
- 排序：`--sort stars|forks|updated|help-wanted-issues`，默认 best-match。
- `--limit` 最大 1000，但给人看的通常 5-15 条足够，多了纯占上下文。
- 也可以不写关键词只用过滤，比如 `gh search repos --topic ai-agent --topic self-hosted --sort stars`。
- 关键词里能直接写 GitHub 搜索语法（`language:rust stars:>500`），但更推荐用 flag，避免和 gh 自己的参数打架。

筛选后的收尾动作：

- **topic 组合有语义噪声**（`--topic note-taking` 会混进日记、生活管理类项目），先按 description 筛掉不对味的，再用关键词交叉验证一次。
- **「还在维护」要看 commit 而不是搜索结果的 `updatedAt`**（`updatedAt` 连改个描述都会刷新）。挑出候选后用 core 接口批量确认，不用 sleep：
  ```bash
  for r in usememos/memos siyuan-note/siyuan; do
    gh repo view "$r" --json nameWithOwner,pushedAt,latestRelease \
      --jq '"\(.nameWithOwner)  pushed \(.pushedAt[:10])  release \(.latestRelease.tagName // "无")"'
  done
  ```

## 2. GitHub Trending

gh 没有原生 trending 子命令，用随 skill 分发的脚本（`gh api` 抓页面 HTML + 系统 perl 解析）：

```bash
bash <skill 目录>/scripts/gh_trending.sh [--since daily|weekly|monthly] [--lang python] [--limit 15]
```

输出格式与搜索一致：`序号. owner/repo  ★总数 · +本期新增 · fork 数 · 语言` + 描述 + URL。

- `--lang` 是编程语言（python/rust/typescript/c++/c# 都行，脚本会做 URL 编码），不是自然语言。要看中文圈的项目只能手改 url 加 `&spoken_language_code=zh`。
- `--since`、`--limit` 非法值 exit 2 并说明原因，不用猜。
- **用退出码区分三种情况**，别只看提示语：
  - exit 0 且有条目 → 正常
  - exit 0 且 stderr 说「该条件没有 Trend 结果」→ 真的没数据，换周期/语言再试
  - exit 1 且 stderr 说「gh api 请求失败」→ gh 未装/未登录/限流/断网，去修环境，**不要**换参数重试
  - exit 1 且 stderr 说「页面有 N 个条目但一个都没解析出来」→ GitHub 改版了，退回 `gh api "https://github.com/trending" | head -200` 人工确认，或改用搜索近似：`gh search repos --created ">$(date -d '-7 days' +%F)" --stars ">=100" --sort stars --limit 15`
- 条目数由页面决定，通常 5-25 条，少于 `--limit` 属正常，不是脚本丢数据。
- 榜单语义是“当前在涨星”，含大量存量项目；用户问“这周有什么新东西”时要另外用 `--created` 搜一次，两类结果分开给。

## 3. 看单个仓库详情

```bash
gh repo view owner/name --json nameWithOwner,description,stargazerCount,forkCount,primaryLanguage,licenseInfo,pushedAt,homepageUrl,repositoryTopics,latestRelease
gh api repos/owner/name/readme -H "Accept: application/vnd.github.raw" | head -80   # README 前 80 行
gh api "repos/owner/name/commits?per_page=5" --jq '.[] | "\(.commit.author.date[:10])  \(.commit.message | split("\n")[0])"'
gh release list -R owner/name --limit 3
gh api repos/owner/name --jq '{stars:.stargazers_count, issues:.open_issues_count, forks:.forks_count, pushed:.pushed_at, archived:.archived}'
```

字段名容易搞混：`gh repo view` 用 `stargazerCount`/`forkCount`，`gh search repos --json` 用 `stargazersCount`/`forksCount`。报 `Unknown JSON field` 时用报错里自带的 `Available fields` 列表核对。

判断“还值不值得用”看这几项，缺一项都容易误判：

- `pushedAt` 只看最近一次推送，改个 README 也会刷新，**必须配 commit 历史**看节奏（几个月一个提交基本等于弃坑）。
- `latestRelease: null` 只代表没打过 release，常见于持续部署项目，**不等于停更**，补看 tag 和 commit。
- `archived: true` 才是明确的官方弃坑信号。
- open issues 与 stars 的比例、issue 区有没有“项目已暂停/无人维护”的反馈，往往比 star 数说明问题。
- README 只读前几十行，别整份灌进上下文。

## 怎么回给用户

搜索结果不是答案，给结论才有用。推荐结构：

1. 一句话结论（“找了 6 个都还在维护的” / “这个库 8 个月没推送，不建议当底座”）
2. 表格：项目（带链接）| Stars | 语言/更新时间或最新版本 | 一句话定位
3. 一句“怎么选”：按场景给 2-4 条建议，而不是让用户自己从表里挑
4. 明确说出你筛掉了什么、为什么（比如“karakeep 是书签收集不是笔记，没算进来”）

数字统一用 `k` 单位，日期统一 `MM-DD`（跨年再加年份）。trending 脚本自带 `★32.2k · +499` 这种格式，搜索结果是原始数字，混用时统一一下观感。

## 常见坑

- **词越多命中越少**：多个词默认是 AND。“personal AI assistant self-hosted” 这类长短语实测只剩个位数，比两词查询少一个数量级。先用 2 个词或 `--topic`，不够再放宽；`--topic` 组合比长关键词可靠得多。
- 搜不到先怀疑过滤条件：去掉 `--stars`/`--language` 重跑一次，能搜到说明是过滤太严。
- **gh 自身没有超时**，遇到坏代理或丢包会无限挂。网络环境可疑时一律 `timeout 20 gh ...` 跑；`TLS handshake timeout` / `EOF` 才是抖动，重试一次即可。
- 只有 `rate limit` 报错才需要等 60 秒。
- 输出给用户时保留 URL 原文，不要改成相对路径或行内代码块，用户要能直接点开。
