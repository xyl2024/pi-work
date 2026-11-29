#!/bin/sh
set -eu

SOURCE="${PI_WORK_SKILLS_HOME:-/opt/pi-work-skills}"
TARGET="${HOME:-/root}/.pi-work/skills"

if [ -d "$SOURCE" ]; then
  mkdir -p "$TARGET"
  for skill in "$SOURCE"/*; do
    [ -d "$skill" ] || continue
    name="$(basename "$skill")"
    [ -e "$TARGET/$name" ] && continue
    cp -a "$skill" "$TARGET/$name"
  done
fi

exec "$@"
