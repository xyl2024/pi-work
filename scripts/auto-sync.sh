#!/usr/bin/env bash
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UPSTREAM="${AUTO_SYNC_UPSTREAM:-origin/main}"
LOG="$REPO/.git/auto-sync.log"
LOCK="$REPO/.git/auto-sync.lock"
LOG_LIMIT=1000

log() { printf '%s  %s\n' "$(date '+%F %T')" "$*" >>"$LOG"; }

exec 9>"$LOCK"
if ! flock -n 9; then
  log "skip: previous run still in progress"
  exit 0
fi

if [ -f "$LOG" ] && [ "$(wc -l <"$LOG")" -gt "$LOG_LIMIT" ]; then
  tail -n "$LOG_LIMIT" "$LOG" >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi

cd "$REPO" || { log "fail: cannot cd $REPO"; exit 1; }

for marker in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG; do
  if [ -e "$REPO/.git/$marker" ]; then
    log "skip: repository stopped in the middle of $marker"
    exit 0
  fi
done

dirty="$(git status --porcelain)"
if [ -n "$dirty" ]; then
  log "skip: working tree dirty ($(printf '%s\n' "$dirty" | wc -l) path(s))"
  exit 0
fi

if ! git fetch --quiet origin; then
  log "fail: git fetch origin"
  exit 1
fi

ahead="$(git rev-list --count "$UPSTREAM"..HEAD)"
behind="$(git rev-list --count HEAD.."$UPSTREAM")"

if [ "$ahead" -gt 0 ] && [ "$behind" -gt 0 ]; then
  log "diverged: ahead $ahead / behind $behind against $UPSTREAM — resolve by hand"
  exit 0
fi

if [ "$ahead" -gt 0 ]; then
  log "idle: ahead $ahead, nothing to pull"
  exit 0
fi

if [ "$behind" -eq 0 ]; then
  log "idle: up to date"
  exit 0
fi

before="$(git rev-parse HEAD)"

if ! git merge --ff-only --quiet "$UPSTREAM" >>"$LOG" 2>&1; then
  log "fail: fast-forward merge to $UPSTREAM refused"
  exit 1
fi

after="$(git rev-parse HEAD)"
log "pulled: $behind commit(s) ${before:0:8}..${after:0:8}"

if ! git diff --quiet "$before" "$after" -- pnpm-lock.yaml package.json; then
  log "notice: dependency manifest changed — run pnpm install"
fi

if ! git diff --quiet "$before" "$after" -- next.config.js next.config.mjs tsconfig.json; then
  log "notice: build config changed — rebuild and restart the server"
fi

exit 0
