#
# piwork-base:node24-playwright-cli-dws — node24-playwright-cli + DingTalk Workspace CLI (dws) + 其 Agent Skills
#
# 增量镜像：FROM piwork-base:node24-playwright-cli（见 ../node24-playwright-cli/Dockerfile）。
# 构造顺序（build.sh 按目录名顺序构建）：node24-dev → node24-playwright-cli → 本镜像。
#
# 装了什么：
#   - 继承 playwright-cli + Chromium/headless shell/ffmpeg + 浏览器系统依赖 + playwright-cli skill
#   - 追加 dws 二进制 → /usr/local/bin/dws（官方 install.sh，linux/amd64 预编译包）
#   - 追加 Agent Skills（multi 布局，dingtalk-*）→ /opt/dws-home/.agents/skills
#   - /usr/local/bin/piwork-entrypoint.sh：启动时把两套 skills 播种到 $HOME，再 exec 原始 CMD。
#
# 构建（国内网络必须走宿主机 7897 代理，详见 ../README.md）：
#   ./build.sh node24-dev node24-playwright-cli node24-playwright-cli-dws

ARG BASE_IMAGE=piwork-base:node24-playwright-cli

FROM ${BASE_IMAGE}

ARG HTTP_PROXY
ARG HTTPS_PROXY
ARG http_proxy
ARG https_proxy
ARG NO_PROXY
ARG no_proxy

LABEL org.opencontainers.image.title="piwork-base" \
      org.opencontainers.image.description="node24-dev + Playwright CLI with Chromium + DingTalk Workspace CLI (dws) and agent skills" \
      org.opencontainers.image.source="pi-work/docker-base-images"

ARG DWS_VERSION=latest
ARG DWS_SKILL_MODE=multi
ARG DWS_INSTALL_SCRIPT_URL=https://raw.githubusercontent.com/DingTalk-Real-AI/dingtalk-workspace-cli/main/scripts/install.sh

ENV DWS_SKILLS_HOME=/opt/dws-home

RUN set -eux; \
    curl -fsSL "${DWS_INSTALL_SCRIPT_URL}" -o /tmp/dws-install.sh; \
    HOME="${DWS_SKILLS_HOME}" \
    DWS_INSTALL_DIR=/usr/local/bin \
    DWS_VERSION="${DWS_VERSION}" \
    DWS_SKILL_MODE="${DWS_SKILL_MODE}" \
    sh /tmp/dws-install.sh; \
    rm -f /tmp/dws-install.sh; \
    rm -rf "${DWS_SKILLS_HOME}"/.cache "${DWS_SKILLS_HOME}"/.npm

COPY entrypoint.sh /usr/local/bin/piwork-entrypoint.sh
RUN chmod +x /usr/local/bin/piwork-entrypoint.sh

RUN set -eux; \
    playwright-cli --version; \
    dws version; \
    playwright_count="$(find "${PLAYWRIGHT_CLI_SKILLS_HOME}/.agents/skills" -maxdepth 3 -name SKILL.md | wc -l)"; \
    dws_count="$(find "${DWS_SKILLS_HOME}/.agents/skills" -maxdepth 2 -name SKILL.md | wc -l)"; \
    echo "playwright-cli skills: ${playwright_count}, dws skills: ${dws_count}"; \
    [ "${playwright_count}" -gt 0 ]; \
    [ "${dws_count}" -gt 0 ]

WORKDIR /app

ENTRYPOINT ["/usr/local/bin/piwork-entrypoint.sh"]
CMD ["bash"]
