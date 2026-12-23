# docker-base-images

存放构建 Pi Work 相关 Docker 基础镜像的 Dockerfile。每个子目录是一个镜像定义，
目录名即 tag 后缀（`node24-dev/Dockerfile` → `piwork-base:node24-dev`），
`build.sh` 按目录名构建。

## 镜像清单

| 镜像 | Dockerfile | 说明 |
| --- | --- | --- |
| `piwork-base:node24-dev` | [`node24-dev/Dockerfile`](node24-dev/Dockerfile) | Node 24（bookworm-slim）+ Python 3 + Git + sshpass + build-essential/cmake 等基础开发工具；可直接作为根目录 `Dockerfile` 的 `BASE_IMAGE` |
| `piwork-base:node24-dws` | [`node24-dws/Dockerfile`](node24-dws/Dockerfile) | 增量自 `node24-dev`：加装钉钉 [dws](https://github.com/DingTalk-Real-AI/dingtalk-workspace-cli) CLI（`/usr/local/bin/dws`）+ 16 个 `dingtalk-*` Agent Skills |
| `piwork-base:node24-playwright-cli` | [`node24-playwright-cli/Dockerfile`](node24-playwright-cli/Dockerfile) | 增量自 `node24-dev`：加装 [`@playwright/cli`](https://github.com/microsoft/playwright-cli)（`playwright-cli` 命令）+ Chromium/headless shell/ffmpeg + 浏览器系统依赖 + `playwright-cli` Agent Skill |
| `piwork-base:node24-playwright-cli-dws` | [`node24-playwright-cli-dws/Dockerfile`](node24-playwright-cli-dws/Dockerfile) | 增量自 `node24-playwright-cli`：再加装 dingtalk [dws](https://github.com/DingTalk-Real-AI/dingtalk-workspace-cli) CLI + 16 个 `dingtalk-*` Agent Skills |

## 网络与代理（这台机器实测结论）

宿主机是 WSL2 + **Mirrored** 网络模式，代理只监听 `127.0.0.1:7897`：

- **镜像层拉取**由 Docker daemon 的代理配置负责（`docker info` 里已有 `HTTP Proxy`），一般不用管。
- **BuildKit 的 RUN 步骤**（apt、corepack 下载 pnpm）默认在 bridge 网络里，实测：
  - 直连 `deb.debian.org` / `registry.npmjs.org` / `nodejs.org` **超时不通**（只有 github.com 能通）；
  - `host.docker.internal`（= `172.17.0.1`）→ **Connection refused**，`--add-host=...:host-gateway` 同样不通。
- 唯一可用组合：**`--network host` + `http://127.0.0.1:7897`**。`build.sh` 已默认这样传；
  代理不在跑、或本来就能直连的机器上，用 `PROXY= NETWORK= ./build.sh xxx` 跑纯默认路径（不传代理也不传 `--network`）。

Dockerfile 只把代理声明成 `ARG HTTP_PROXY/HTTPS_PROXY/NO_PROXY`，不写进最终镜像的 `ENV`；
apt 代理临时写进 `/etc/apt/apt.conf.d/99-build-proxy` 并在同一层删除。

代理没在跑（或者换了机器）时：`PROXY=http://127.0.0.1:7890 ./build.sh node24-dev`。

## dws 增量镜像（node24-dws）

- 二进制：官方 `install.sh` 装到 `/usr/local/bin/dws`（`DWS_VERSION` 可固定版本）。
- Skills：装在 `/opt/dws-home/.agents/skills`（multi 布局，16 个 `dingtalk-*`）。
- **为什么不放 `/root`**：运行容器把宿主机目录挂到 `/root`（HOME），镜像里 `/root` 下的东西会被整个盖掉。
  所以镜像带 `ENTRYPOINT /usr/local/bin/piwork-entrypoint.sh`，启动时把 skills 播种到
  `$HOME/.agents/skills` 和 `$HOME/.pi/agent/skills`（已存在的同名 skill 不覆盖），然后 exec 原 CMD。
  想换成用户自己 `dws skill setup` 的版本：删掉 `$HOME/.agents/skills/dingtalk-*` 再重启即可。
- 首次使用需登录：`docker exec -it <容器> dws auth login --device`，凭据落在 `~/.dws` + `~/.local/share/dws-cli`（即挂在 `/root` 的卷里，可持久化）。

```bash
cd docker-base-images && ./build.sh node24-dev node24-dws
```

## Playwright CLI 增量镜像（node24-playwright-cli）

`piwork-base:node24-playwright-cli` ≈ 2.75GB，是一条从零到「agent 能自己开浏览器」的完整链路：

| 步骤 | 命令 | 产物 |
| --- | --- | --- |
| CLI 本体 | `npm install -g @playwright/cli@latest` | `/usr/local/bin/playwright-cli`（自带 playwright-core，非单独装 `playwright` 包） |
| 浏览器 + 系统依赖 | `playwright-cli install-browser chromium --with-deps` | `/opt/ms-playwright/{chromium,chromium_headless_shell,ffmpeg}`（≈700MB）+ apt 库（≈250MB） |
| Agent Skill | `HOME=/opt/playwright-cli-home playwright-cli install --skills=agents --global` | `/opt/playwright-cli-home/.agents/skills/playwright-cli`（SKILL.md + 10 篇 references，104KB） |
| 运行时播种 | `ENTRYPOINT /usr/local/bin/piwork-entrypoint.sh` | 启动时把 skill 拷到 `$HOME/.agents/skills`、`$HOME/.pi/agent/skills`、`$HOME/.pi-work/skills`（已存在的不覆盖） |

几个必须知道的点（都是本机实测踩出来的）：

- **`PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright`**：默认落盘在 `$HOME/.cache/ms-playwright`，而运行容器会把宿主机目录挂到 `/root`，会被整个盖掉。ENV 固定后浏览器二进制不受挂载影响。
- **`PLAYWRIGHT_MCP_BROWSER=chromium`**：CLI 默认开 `chrome` channel，只装 chromium 时裸跑 `playwright-cli open` 会报
  `Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome`。ENV 给了开箱可用的默认值，命令行 `--browser=chrome` 仍可覆盖。
- **`--with-deps` 会顺带装 `fonts-wqy-zenhei`**，中文页面截图不会豆腐块；`fonts-noto-color-emoji`/`fonts-liberation` 也在其中。
- **`xvfb` + `xauth`**：容器里没有 X server，`--headed` 会 `Missing X server or $DISPLAY` 直接退出。要看真实窗口就用
  `xvfb-run -a --server-args="-screen 0 1280x800x24" playwright-cli open <url> --headed`（实测可用）。headless 不需要。
- **构建期代理**：`install-browser --with-deps` 内部的 apt 和 CDN 下载都吃 `HTTP(S)_PROXY` 环境变量，`build.sh` 已经传好，
  配合 `--network host` 才通。二进制默认走官方 CDN（`cdn.playwright.dev`），偶发 `prss.microsoft.com` 超时后会自动重试成功。
- **CLI 自己的缓存**（`$HOME/.cache/ms-playwright/cli-update-check.json`、daemon 日志）仍会写在挂载的 `$HOME` 里，属于运行期数据，不影响功能。

可调参数（`build.sh` 只转发 `UPSTREAM_IMAGE`／`PNPM_VERSION`，其余手动传 `--build-arg`）：

| 参数 | 默认值 | 作用 |
| --- | --- | --- |
| `PLAYWRIGHT_CLI_VERSION` | `latest` | 固定 CLI 版本（实测 `0.1.26`，自带 playwright-core `1.66.0-alpha-2026-12-10`） |
| `PLAYWRIGHT_BROWSERS` | `chromium` | 空格分隔多装几个，如 `"chromium firefox webkit"`（每多一个 +100~200MB） |
| `PLAYWRIGHT_SKILL_MODE` | `agents` | `claude` 则落 `.claude/skills` |
| `PLAYWRIGHT_DOWNLOAD_HOST` | 空（官方 CDN） | 二进制镜像站，如 `https://cdn.npmmirror.com/binaries/playwright` |
| `NPM_REGISTRY` | `https://registry.npmjs.org` | 只影响 CLI 安装层 |

实测验证过的行为：

```bash
# 构建（约 6 分钟，主要是 700MB 浏览器下载）
cd docker-base-images && ./build.sh node24-dev node24-playwright-cli

# 冒烟（构建期自检已经跑过同样一套：open data: URL → eval → screenshot → close）
docker run --rm --network host -w /app piwork-base:node24-playwright-cli \
  bash -lc 'playwright-cli open https://example.com && playwright-cli screenshot --filename=/tmp/s.png && playwright-cli close'

# 模拟 pi-work 的 HOME 挂载：浏览器仍在 /opt、skill 被播种进 $HOME
docker run --rm --network host -v /tmp/fakehome:/root -w /app piwork-base:node24-playwright-cli \
  bash -lc 'ls $HOME/.agents/skills && playwright-cli open https://example.com'
```

交互链路（`open` → `find` → `fill/click` → `eval` → `screenshot`）也在 `https://demo.playwright.dev/todomvc/` 上跑通过。

**注意**：`ENTRYPOINT` 会被 pi-work 根目录 `Dockerfile` 的 runtime 阶段覆盖。根目录的
`scripts/docker-entrypoint.sh` 除了播种自身 `agent-skills/`，也认 `PLAYWRIGHT_CLI_SKILLS_HOME` /
`DWS_SKILLS_HOME`，所以 `BASE_IMAGE=piwork-base:node24-playwright-cli` 构建出的 `pi-work` 镜像
启动时会把 `playwright-cli` 一并播种到 `$HOME/.pi-work/skills`（`node24-dws` 的 `dingtalk-*` 同理，
16 个一起进）。已存在的同名 skill 不覆盖，宿主卷里的版本仍然优先。

旧基础镜像（entrypoint 只认 `PI_WORK_SKILLS_HOME`）需要时在容器内手动拷一次：

```bash
cp -a /opt/playwright-cli-home/.agents/skills/playwright-cli "$HOME/.agents/skills/"
```

## 用法

```bash
cd docker-base-images
./build.sh                 # 构建全部
./build.sh node24-dev      # 构建指定镜像
./build.sh node24-dev node24-playwright-cli node24-playwright-cli-dws
```

`piwork-base:node24-playwright-cli-dws` 同时带两套 skills，构建后可用它出 `pi-work` 镜像：

```bash
docker buildx build --network host \
  --build-arg HTTP_PROXY=http://127.0.0.1:7897 --build-arg HTTPS_PROXY=http://127.0.0.1:7897 \
  --build-arg BASE_IMAGE=piwork-base:node24-playwright-cli-dws \
  --build-arg COREPACK_HOME=/usr/local/corepack \
  --build-arg NO_PROXY=fonts.googleapis.com,fonts.gstatic.com,localhost,127.0.0.1,::1 \
  -t pi-work:playwright-cli-dws .
```

`NO_PROXY` 放过 Google Fonts：本机代理拉 `fonts.googleapis.com` 会超时，绕过后 `next build` 才能拿到 `Inter` / `Noto Sans Mono`。

常用覆盖项（都是环境变量）：

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `PROXY` | `http://127.0.0.1:7897` | 传给构建的 `HTTP(S)_PROXY` |
| `NO_PROXY` | `localhost,127.0.0.1,::1` | 免代理地址 |
| `NETWORK` | `host` | BuildKit 容器网络，置空则用默认 bridge |
| `UPSTREAM_IMAGE` | 空（用 Dockerfile 里的 `node:24-bookworm-slim`） | 换上游基础镜像/镜像站 |
| `PNPM_VERSION` | 空（Dockerfile 里 `11.5.2`） | corepack 预热的 pnpm 版本 |
| `COREPACK_NPM_REGISTRY` / `NPM_REGISTRY` | 空（走 `registry.npmjs.org`） | 需手工补 `--build-arg`，只影响 corepack 预热层 |
| `PUSH` / `IMAGE_REGISTRY` | 空 | 构建后打 tag 并推送 |

忽略缓存全量重建：给 buildx 追加 `--no-cache`（或复制下面的手动命令）。

```bash
docker buildx build --no-cache --network host \
  --build-arg HTTP_PROXY=http://127.0.0.1:7897 \
  --build-arg HTTPS_PROXY=http://127.0.0.1:7897 \
  -t piwork-base:node24-dev -f node24-dev/Dockerfile node24-dev
```

## 用这些基础镜像构建 pi-work

根目录 `Dockerfile` 的三个阶段都吃 `BASE_IMAGE`，直接指过来即可：

```bash
cd /home/alone/p/pi-work
docker buildx build --network host \
  --build-arg HTTP_PROXY=http://127.0.0.1:7897 \
  --build-arg HTTPS_PROXY=http://127.0.0.1:7897 \
  --build-arg BASE_IMAGE=piwork-base:node24-dev \
  --build-arg COREPACK_HOME=/usr/local/corepack \
  -t pi-work:base .
```

代理参数照样要传：根目录 `Dockerfile` 没声明 `ARG HTTP_PROXY`，但 Docker 保留名会自动注入到 RUN 环境
（实测可用）；`--network host` 也必需，否则 corepack 下载 pnpm 会超时。

用 dws 基础镜像时把 `BASE_IMAGE` 换成 `piwork-base:node24-dws`，tag 建议 `pi-work:dws`。

> 本机实测坑：容器内经代理拉 `registry.npmjs.org` 只有 ~150KB/s 且大包（typescript / @next/swc）频繁超时，
> `pnpm install` 直接失败。构建时临时给 `.npmrc` 追加 `registry=https://registry.npmmirror.com`（直连 2.9MB/s）即可，
> 构建完还原：
>
> ```bash
> cp .npmrc /tmp/npmrc.bak && printf 'registry=https://registry.npmmirror.com\n' >> .npmrc
> docker buildx build --network host \
>   --build-arg HTTP_PROXY=http://127.0.0.1:7897 --build-arg HTTPS_PROXY=http://127.0.0.1:7897 \
>   --build-arg BASE_IMAGE=piwork-base:node24-dws --build-arg COREPACK_HOME=/usr/local/corepack \
>   -t pi-work:dws .
> cp /tmp/npmrc.bak .npmrc
> ```

`COREPACK_HOME` 是新加的参数（默认 `/root/.cache/node/corepack`）：本基础镜像把 corepack 缓存固定在
`/usr/local/corepack`，要告诉根目录的 `Dockerfile` 去哪里修 `gyp_main.py` 的执行位。

走 compose 时，`docker-compose.yml` 里只映射了 `BASE_IMAGE`，代理要自己补进 `build.args`，
构建网络则通过 Compose 的 `build.network: host` 配置：

```yaml
    build:
      context: .
      network: host
      args:
        BASE_IMAGE: ${BASE_IMAGE:-node:24-bookworm-slim}
        COREPACK_HOME: ${COREPACK_HOME:-/root/.cache/node/corepack}
        HTTP_PROXY: ${HTTP_PROXY:-http://127.0.0.1:7897}
        HTTPS_PROXY: ${HTTPS_PROXY:-http://127.0.0.1:7897}
```

基础镜像已经满足根目录 `Dockerfile` 对 `BASE_IMAGE` 的两条硬性要求（Node >= 22 + corepack、
python3/make/g++），那几个阶段的 `apt-get install python3 make g++` 会因为依赖已满足直接跳过
（实测 21 秒 vs 裸镜像的几分钟）；额外提供的 git/curl/rg/vim 也方便在容器里直接排查问题。

zsh 不由基础镜像提供：根目录 `Dockerfile` 的 runtime 阶段自行检测包管理器（apt/apk/dnf/microdnf/yum）
安装 zsh，并把 `SHELL` 固定为 `/bin/zsh`，所以终端面板在任何 `BASE_IMAGE` 下都是 zsh。

同一个 RUN 里还会从网络（GitHub tarball，不依赖 `git`）取 oh-my-zsh 与两个插件：

| 内容 | 落盘位置 |
| --- | --- |
| oh-my-zsh（含 `mgutz` 主题） | `/opt/oh-my-zsh` |
| `zsh-autosuggestions` / `zsh-syntax-highlighting` | `/opt/oh-my-zsh/custom/plugins/` |
| 默认配置（`ZSH_THEME="mgutz"` + plugins） | `/etc/pi-work-zshrc` |
| ASCII 图案 | `/etc/pi-work-banner`（交互式终端首次登录时由 zshrc `cat`） |
| 欢迎语（按时段问候 + CPU/内存/磁盘） | `/etc/pi-work-welcome.zsh`（来自 `scripts/docker-zsh-welcome.zsh`） |
| 触发点 | `/etc/zsh/zshrc`（无 `/etc/zsh` 时为 `/etc/zshrc`）末尾 source 上一行 |

放 `/opt` 而不是 `/root/.oh-my-zsh` 的原因同 dws skills：运行容器把宿主机目录挂到 `/root`，镜像里
`/root` 下的东西会被挂载点盖掉。用户 `$HOME` 里自带 `.zshrc` 时照常叠加，自定义主题仍然生效。

`/etc/pi-work-banner` 与 `/etc/pi-work-welcome.zsh` 只在 `[ -t 1 ]` 且本进程没设过 `PI_WORK_BANNER` 时
输出（非交互和嵌套 shell 都不重复打印），而 `/etc/pi-work-zshrc` 本身无限定条件，照常加载主题和插件。
改欢迎语只改 `scripts/docker-zsh-welcome.zsh`，不必动 Dockerfile。

可调参数：`--build-arg OMZ_REF=<分支或 tag>`（默认 `master`）、`--build-arg OMZ_MIRROR=<镜像站>`（默认
`https://github.com`）。想在这种基础镜像里也直接手敲带主题的 zsh，需要自己在 `node24-dev/Dockerfile`
的 apt 列表里加 `zsh`（主题配置同样不进基础镜像，避免开发容器被动改 shell）。

已验证（本机制成的实物）：最新基础镜像及使用它的 `pi-work:base` 全量构建通过
（包括 better-sqlite3 / node-pty 源码编译、Next.js 编译和 TypeScript 检查）。
此前版本已验证容器内 `next start` 能启动并返回 307 → `/login`；
最新版本的容器启动冒烟命令被执行权限拒绝，尚未重新验证。
Shell 语法检查（`bash -n build.sh`）通过。默认 `node:24-bookworm-slim` 和 Compose 构建路径尚未重新验证。

只想起个开发容器时用：

```bash
docker run --rm -it --network host -v "$PWD":/app -w /app piwork-base:node24-dev bash
```

## 新增镜像的约定

1. 新建 `<name>/Dockerfile`，`build.sh` 会自动产出 `piwork-base:<name>`；目录就是构建上下文，
   只放该镜像需要的文件（不要往这里塞大文件，上下文即缓存 key）。
2. 上游镜像通过 `ARG UPSTREAM_IMAGE` 声明，方便换镜像站。
3. 需要外网的步骤只走 `ARG` 代理，不要硬编码 `127.0.0.1:7897` 到镜像内容里。
4. 最后一个 `RUN` 做自检（打印关键工具版本），构建成功即代表镜像可用。
5. 在本文件的「镜像清单」补一行。
6. `FROM` 之后的 `ARG` 位置会参与层缓存 key：把它插在一个已存在的 RUN 之前，那一层及其后续会全部重跑
   （apt 层实测代价：6 分钟 / 300MB）。需要新增可调参数时，尽量放在真正使用它的 RUN 前面，
   或者放到文件末尾／另一个阶段里。

## 体积与取舍

- `piwork-base:node24-dev` ≈ 1.25GB（上游 `node:24-bookworm-slim` 本身只占很小一部分，
  build-essential/cmake/vim-nox/python3-pip 这套开发工具链占了大头）。
- 用它当 `BASE_IMAGE` 构建出的 `pi-work:base` ≈ 2.59GB，比 `node:24-bookworm-slim` 直出的 `pi-work:slim`（≈1.67GB）大一圈——
  runtime 阶段继承了完整工具链。要出小镜像就继续用默认 `BASE_IMAGE`，要「跑起来就能排障」就用这个。
- 构建期 npm 大包（next / monaco-editor / echarts 等）经代理偶发 `error (23)` 重试，实测仍能在 6 分钟内装完；
  要更稳可以自己给 `pnpm install` 前补一条 npm registry 指向 npmmirror。
