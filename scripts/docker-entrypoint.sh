#!/bin/sh
set -eu

TARGET="${HOME:-/root}/.pi-work/skills"

seed() {
  [ -d "$1" ] || return 0
  mkdir -p "$TARGET"
  for skill in "$1"/*; do
    [ -d "$skill" ] || continue
    name="$(basename "$skill")"
    if [ ! -e "$TARGET/$name" ]; then cp -a "$skill" "$TARGET/$name"; fi
  done
}

seed "${PI_WORK_SKILLS_HOME:-/opt/pi-work-skills}"
seed "${PLAYWRIGHT_CLI_SKILLS_HOME:-/opt/playwright-cli-home}/.agents/skills"
seed "${DWS_SKILLS_HOME:-/opt/dws-home}/.agents/skills"

exec "$@"
