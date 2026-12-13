#
# Build + run pi-work on a minimal Debian base. Override the base if needed:
#   docker build --build-arg BASE_IMAGE=xxx .
# Any base must provide Node >= 22 + corepack, and python3/make/g++ for the
# better-sqlite3 and node-pty native builds. The runtime stage installs zsh,
# oh-my-zsh and its theme/plugins itself (apt/apk/dnf/microdnf/yum), so no base
# image has to ship any of it.

# Must precede FROM to be usable in FROM lines.
ARG BASE_IMAGE=node:24-bookworm-slim

# ============================================================
# Stage 1 — build
# ============================================================
FROM ${BASE_IMAGE} AS builder

WORKDIR /app

# Native modules (better-sqlite3, node-pty) compile from source: slim images
# ship neither python3 nor the C++ toolchain.
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

# pnpm version comes from package.json "packageManager" (fetched on first use).
# COREPACK_HOME is only overridden for base images that keep the corepack cache
# outside the default /root/.cache/node/corepack (docker-base-images/ pins it to
# /usr/local/corepack). Not exported as ENV, so the image's own HOME stays in charge.
ARG COREPACK_HOME=/root/.cache/node/corepack
RUN corepack enable

# public/ and scripts/ must exist before install: the root postinstall
# (scripts/copy-pdf-worker.mjs) writes public/pdf.worker.min.mjs. pnpm-workspace.yaml
# carries the pnpm settings needed for an identical resolution.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY public/     ./public
COPY scripts/    ./scripts
# The published pnpm tarball ships node-gyp's gyp_main.py as 0644; make then
# fails with "Permission denied" whenever it regenerates the build Makefile.
RUN corepack pnpm --version >/dev/null \
 && for d in /root/.cache/node/corepack "${COREPACK_HOME}"; do \
      if [ -d "$d" ]; then find "$d" -path '*node-gyp/gyp/gyp_main.py' -exec chmod +x {} +; fi; \
    done \
 && pnpm install --frozen-lockfile

# proxy.ts is compiled into .next (next 16 middleware) so it must be here.
COPY tsconfig.json next.config.ts postcss.config.mjs tailwind.config.ts proxy.ts external-packages.js ./

# Source. extensions/ is intentionally skipped: pi loads them from disk at runtime.
COPY app/        ./app
COPY bin/        ./bin
COPY components/ ./components
COPY hooks/      ./hooks
COPY lib/        ./lib
COPY instrumentation.ts ./

RUN pnpm run build \
 && rm -rf .next/cache

# ============================================================
# Stage 2 — production dependencies
# ============================================================
# Kept separate from the runtime stage so the build toolchain (and the pnpm
# store) never lands in the final image.
FROM ${BASE_IMAGE} AS prod-deps

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

# Same override as the builder stage: pass --build-arg COREPACK_HOME=/usr/local/corepack
# when BASE_IMAGE comes from docker-base-images/.
ARG COREPACK_HOME=/root/.cache/node/corepack

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./

# --prod is explicit because pnpm ignores NODE_ENV here. --ignore-scripts skips
# every native postinstall, then we rebuild only the two modules needed at
# runtime: node-pty has no Linux prebuilds, better-sqlite3 must match the ABI.
RUN corepack pnpm --version >/dev/null \
 && for d in /root/.cache/node/corepack "${COREPACK_HOME}"; do \
      if [ -d "$d" ]; then find "$d" -path '*node-gyp/gyp/gyp_main.py' -exec chmod +x {} +; fi; \
    done \
 && pnpm install --prod --ignore-scripts \
 && pnpm rebuild better-sqlite3 node-pty \
 && rm -rf /root/.npm /root/.cache /root/.local /tmp/*

# ============================================================
# Stage 3 — runtime
# ============================================================
FROM ${BASE_IMAGE}

WORKDIR /app

ENV NODE_ENV=production \
    PORT=30141 \
    HOME=/root \
    SHELL=/bin/zsh \
    NEXT_TELEMETRY_DISABLED=1 \
    PI_WORK_SKILLS_HOME=/opt/pi-work-skills

# zsh + oh-my-zsh are part of the runtime contract, not a base-image assumption:
# the terminal panel spawns $SHELL, so it must be a configured interactive shell.
# Everything comes from the network at build time, and the config lands outside
# /root because a host directory is usually mounted over HOME at run time.
# Installed before the build artifacts are copied so source changes don't
# invalidate this layer. Detection instead of a fixed package manager keeps
# base images on any distro family working.
COPY scripts/docker-zsh-welcome.zsh /etc/pi-work-welcome.zsh

ARG OMZ_REF=master
ARG OMZ_MIRROR=https://github.com
RUN set -eux; \
    pkg_install() { \
        if command -v apt-get >/dev/null 2>&1; then \
            apt-get update; \
            apt-get install -y --no-install-recommends "$@"; \
            rm -rf /var/lib/apt/lists/*; \
        elif command -v apk >/dev/null 2>&1; then \
            apk add --no-cache "$@"; \
        elif command -v dnf >/dev/null 2>&1; then \
            dnf install -y "$@"; \
            dnf clean all; \
            rm -rf /var/cache/dnf; \
        elif command -v microdnf >/dev/null 2>&1; then \
            microdnf install -y "$@"; \
            microdnf clean all; \
        elif command -v yum >/dev/null 2>&1; then \
            yum install -y "$@"; \
            yum clean all; \
        else \
            echo "pi-work needs zsh, but BASE_IMAGE has no supported package manager" >&2; \
            exit 1; \
        fi; \
    }; \
    fetch_tarball() { \
        mkdir -p "$2"; \
        curl -fsSL --retry 3 --retry-delay 2 "$1" | tar -xz -C "$2" --strip-components=1; \
    }; \
    pkg_install zsh curl ca-certificates; \
    if [ ! -x /bin/zsh ]; then ln -sf "$(command -v zsh)" /bin/zsh; fi; \
    fetch_tarball "${OMZ_MIRROR}/ohmyzsh/ohmyzsh/archive/refs/heads/${OMZ_REF}.tar.gz" /opt/oh-my-zsh; \
    fetch_tarball "${OMZ_MIRROR}/zsh-users/zsh-autosuggestions/archive/refs/heads/${OMZ_REF}.tar.gz" /opt/oh-my-zsh/custom/plugins/zsh-autosuggestions; \
    fetch_tarball "${OMZ_MIRROR}/zsh-users/zsh-syntax-highlighting/archive/refs/heads/${OMZ_REF}.tar.gz" /opt/oh-my-zsh/custom/plugins/zsh-syntax-highlighting; \
    rm -rf /opt/oh-my-zsh/.github /opt/oh-my-zsh/log/*; \
    printf '%s\n' \
        'export ZSH="/opt/oh-my-zsh"' \
        'ZSH_THEME="mgutz"' \
        'plugins=(git zsh-autosuggestions zsh-syntax-highlighting)' \
        'source "$ZSH/oh-my-zsh.sh"' \
        'if [ -t 1 ] && [ -z "$PI_WORK_BANNER" ]; then' \
        '    export PI_WORK_BANNER=1' \
        '    cat /etc/pi-work-banner' \
        '    [ -r /etc/pi-work-welcome.zsh ] && source /etc/pi-work-welcome.zsh && pi_work_welcome' \
        'fi' \
        > /etc/pi-work-zshrc; \
    printf '%b\n' \
        '\n\033[38;2;122;162;247m░█▀█░▀█▀░░░█░█░█▀█░█▀▄░█░█\033[0m' \
        '\033[38;2;157;124;216m░█▀▀░░█░░░░█▄█░█░█░█▀▄░█▀▄\033[0m' \
        '\033[38;2;187;154;247m░▀░░░▀▀▀░░░▀░▀░▀▀▀░▀░▀░▀░▀\033[0m' \
        '' \
        > /etc/pi-work-banner; \
    if [ -d /etc/zsh ]; then global_rc=/etc/zsh/zshrc; else global_rc=/etc/zshrc; fi; \
    mkdir -p "$(dirname "$global_rc")"; \
    touch "$global_rc"; \
    printf '\n[ -r /etc/pi-work-zshrc ] && source /etc/pi-work-zshrc\n' >> "$global_rc"; \
    /bin/zsh --version; \
    /bin/zsh -n /etc/pi-work-welcome.zsh; \
    mkdir -p /tmp/zsh-verify; \
    HOME=/tmp/zsh-verify /bin/zsh -ic 'echo "theme=$ZSH_THEME plugins=$plugins"' </dev/null; \
    rm -rf /tmp/zsh-verify

COPY --from=builder   /app/.next    ./.next
COPY --from=builder   /app/public   ./public
COPY --from=builder   /app/bin      ./bin
COPY --from=builder   /app/next.config.ts  ./
COPY --from=builder   /app/external-packages.js  ./
COPY --from=prod-deps /app/node_modules    ./node_modules
COPY --from=prod-deps /app/package.json    ./

# Skills live outside /root because a host directory is usually mounted over HOME
# at run time: anything under /root gets covered. The entrypoint seeds them into
# $HOME/.pi-work/skills, skipping names that already exist there, so a host
# volume's own skills keep winning and the image still ships them. Skills that a
# BASE_IMAGE already carries (piwork-base:node24-playwright-cli's playwright-cli,
# node24-dws's dingtalk-*) are seeded from their PLAYWRIGHT_CLI_SKILLS_HOME /
# DWS_SKILLS_HOME by the same entrypoint.
COPY agent-skills/ /opt/pi-work-skills/
COPY scripts/docker-entrypoint.sh /usr/local/bin/pi-work-entrypoint.sh

RUN chmod +x /usr/local/bin/pi-work-entrypoint.sh \
 && count="$(find /opt/pi-work-skills -maxdepth 2 -name SKILL.md | wc -l)" \
 && echo "pi-work skills: ${count}" \
 && [ "${count}" -gt 0 ]

EXPOSE 30141

ENTRYPOINT ["/usr/local/bin/pi-work-entrypoint.sh"]
CMD ["node_modules/.bin/next", "start", "-p", "30141"]
