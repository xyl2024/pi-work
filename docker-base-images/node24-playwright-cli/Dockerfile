#
# piwork-base:node24-playwright-cli — node24-dev + Playwright CLI + Chromium + Agent Skills
#
# 增量镜像：FROM piwork-base:node24-dev（见 ../node24-dev/Dockerfile）。
# 构造顺序（build.sh 按目录名顺序构建，node24-dev 在它之前）。
#
# 装了什么：
#   - @playwright/cli（`playwright-cli` 命令）→ /usr/local/bin/playwright-cli
#   - Chromium + headless shell + ffmpeg → /opt/ms-playwright（PLAYWRIGHT_BROWSERS_PATH）
#   - Chromium 运行所需的 apt 系统库（延用 playwright 自己的 install-deps 清单）+ xvfb/xauth
#   - Agent Skill（playwright-cli，含 10 篇 references）→ /opt/playwright-cli-home/.agents/skills
#   - /usr/local/bin/piwork-entrypoint.sh：容器启动时把 skills 播种到 $HOME，再 exec 原始 CMD。
#
# 为什么浏览器和 skills 不放 $HOME：pi-work 的运行容器把宿主机目录挂到 /root（HOME），
# 镜像里 /root 下的内容会被挂载点整个盖掉。所以浏览器固定在 /opt/ms-playwright（ENV 指过去），
# skills 落在 /opt/playwright-cli-home，运行时再由 entrypoint 补进 $HOME（已存在的不覆盖）。
#
# 构建（国内网络必须走宿主机 7897 代理，详见 ../README.md）：
#   ./build.sh node24-playwright-cli
# 手动等价命令：
#   docker buildx build --network host \
#     --build-arg HTTP_PROXY=http://127.0.0.1:7897 \
#     --build-arg HTTPS_PROXY=http://127.0.0.1:7897 \
#     -t piwork-base:node24-playwright-cli -f node24-playwright-cli/Dockerfile node24-playwright-cli

ARG BASE_IMAGE=piwork-base:node24-dev

FROM ${BASE_IMAGE}

ARG HTTP_PROXY
ARG HTTPS_PROXY
ARG http_proxy
ARG https_proxy
ARG NO_PROXY
ARG no_proxy

LABEL org.opencontainers.image.title="piwork-base" \
      org.opencontainers.image.description="node24-dev + Playwright CLI with Chromium and agent skills" \
      org.opencontainers.image.source="pi-work/docker-base-images"

ENV PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    PLAYWRIGHT_CLI_SKILLS_HOME=/opt/playwright-cli-home \
    # 只装了 chromium，而 CLI 默认开 chrome channel（会找 /opt/google/chrome/chrome 并失败）。
    # 用 env 给个开箱可用的默认值，仍可用 `--browser=chrome` 等命令行参数覆盖。
    PLAYWRIGHT_MCP_BROWSER=chromium

# ============================================================
# CLI 本体
# ============================================================
# latest 随构建日期变化；要可复现就传具体版本（如 0.1.26）。
ARG PLAYWRIGHT_CLI_VERSION=latest
ARG NPM_REGISTRY=https://registry.npmjs.org

RUN set -eux; \
    npm config set registry "${NPM_REGISTRY}"; \
    npm install -g "@playwright/cli@${PLAYWRIGHT_CLI_VERSION}"; \
    playwright-cli --version; \
    rm -rf /root/.npm /root/.npmrc /tmp/*

# ============================================================
# 浏览器二进制 + 系统依赖
# ============================================================
# --with-deps 让 playwright 自己 apt 一遍 chromium 需要的库（libnss3 / libatk* / libcups2 /
# libxkbcommon0 / fonts-wqy-zenhei 等，其中 fonts-wqy-zenhei 顺带解决了中文页面截图豆腐块）。
# 只装 chromium 时 apt 部分约 250MB，二进制约 700MB。
#
# xvfb + xauth 是为了 `--headed`：容器里没有 X server，headed 会直接
# "Missing X server or $DISPLAY" 退出，需要 `xvfb-run -a playwright-cli open --headed`。
ARG PLAYWRIGHT_BROWSERS=chromium
# 可选二进制镜像站，如 https://cdn.npmmirror.com/binaries/playwright（默认走官方 CDN）。
ARG PLAYWRIGHT_DOWNLOAD_HOST=

RUN set -eux; \
    if [ -n "${HTTPS_PROXY}${HTTP_PROXY}${https_proxy}${http_proxy}" ]; then \
        printf 'Acquire::http::Proxy "%s";\nAcquire::https::Proxy "%s";\n' \
            "${HTTP_PROXY:-${http_proxy:-${HTTPS_PROXY:-$https_proxy}}}" "${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-$http_proxy}}}" \
            > /etc/apt/apt.conf.d/99-build-proxy; \
    fi; \
    trap 'rm -f /etc/apt/apt.conf.d/99-build-proxy' EXIT; \
    apt-get update; \
    if [ -n "${PLAYWRIGHT_DOWNLOAD_HOST}" ]; then \
        export PLAYWRIGHT_DOWNLOAD_HOST="${PLAYWRIGHT_DOWNLOAD_HOST}"; \
    fi; \
    playwright-cli install-browser ${PLAYWRIGHT_BROWSERS} --with-deps; \
    apt-get install -y --no-install-recommends xvfb xauth; \
    rm -rf /var/lib/apt/lists/* /var/cache/apt/* /tmp/*

# ============================================================
# Agent Skills
# ============================================================
# 装到独立 HOME，避免写进会被挂载覆盖的 /root。
ARG PLAYWRIGHT_SKILL_MODE=agents

RUN set -eux; \
    HOME="${PLAYWRIGHT_CLI_SKILLS_HOME}" \
    playwright-cli install --skills="${PLAYWRIGHT_SKILL_MODE}" --global; \
    rm -rf "${PLAYWRIGHT_CLI_SKILLS_HOME}/.npm" "${PLAYWRIGHT_CLI_SKILLS_HOME}/.cache" /tmp/*

COPY entrypoint.sh /usr/local/bin/piwork-entrypoint.sh
RUN chmod +x /usr/local/bin/piwork-entrypoint.sh

# ============================================================
# 自检：版本 + 浏览器清单 + 技能数量 + 真跑一次 headless（离线页面）
# ============================================================
RUN set -eux; \
    playwright-cli --version; \
    playwright-cli install-browser --list; \
    count="$(find "${PLAYWRIGHT_CLI_SKILLS_HOME}/.agents/skills" -maxdepth 3 -name SKILL.md | wc -l)"; \
    echo "playwright-cli skills: ${count}"; \
    [ "${count}" -gt 0 ]; \
    mkdir -p /tmp/smoke && cd /tmp/smoke; \
    playwright-cli open 'data:text/html,<title>ok</title><h1>hello</h1>'; \
    playwright-cli eval 'document.title'; \
    playwright-cli screenshot --filename=/tmp/smoke/shot.png; \
    playwright-cli close; \
    test -s /tmp/smoke/shot.png; \
    cd / && rm -rf /tmp/smoke

WORKDIR /app

ENTRYPOINT ["/usr/local/bin/piwork-entrypoint.sh"]
CMD ["bash"]
