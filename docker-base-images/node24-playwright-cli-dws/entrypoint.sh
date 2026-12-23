#!/bin/sh
# 把镜像内置的 playwright-cli 与 dws skills 播种到当前 $HOME，再 exec 原始 CMD。
# 目标目录里已存在的同名 skill 不会被覆盖（运行时自己装/改过的版本优先）。
set -e

HOME_DIR="${HOME:-/root}"
TARGETS="$HOME_DIR/.agents/skills $HOME_DIR/.pi/agent/skills $HOME_DIR/.pi-work/skills"

seed() {
  source="$1"
  [ -d "$source" ] || return 0
  for target in $TARGETS; do
    mkdir -p "$target"
    for skill in "$source"/*; do
      [ -d "$skill" ] || continue
      name="$(basename "$skill")"
      [ -e "$target/$name" ] && continue
      cp -a "$skill" "$target/$name"
    done
  done
}

seed "${PLAYWRIGHT_CLI_SKILLS_HOME:-/opt/playwright-cli-home}/.agents/skills"
seed "${DWS_SKILLS_HOME:-/opt/dws-home}/.agents/skills"

exec "$@"
