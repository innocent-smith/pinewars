#!/usr/bin/env bash
# Puts GitHub's `main` live by itself: merging into main (or pushing to it) IS the go-ahead to ship (Jake, 2026-12-07).
# Runs in CT 105 every two minutes (pinewars-deploy.timer). Each run:
#   1. asks GitHub where `main` is; nothing to do if that's already up, or already failed;
#   2. waits for GitHub's tests on that commit, and never deploys one they failed on;
#   3. builds it in a throwaway node container;
#   4. swaps it in right away, even with people playing (Jake, 2026-12-07: never hold a deploy for players). The
#      restart ends battles in progress: their pages say the game is being updated, reload to the new version and
#      land on the title screen. Like deploy.sh, it keeps the old copy, checks health and that the page served is
#      the new one, and puts the old copy back if not.
# If main moves again before a commit goes out, the newer one goes instead (it holds the older one's work too).
# It notes what it does in /docker/pinewars/auto-deploy.log. Install or update it with deploy/install-auto-deploy.sh.
# It never updates itself: a change to this file reaches the server only when that's run again.
set -euo pipefail

REPO=${REPO:-https://github.com/innocent-smith/pinewars.git}
API=${API:-https://api.github.com/repos/innocent-smith/pinewars}
BRANCH=${BRANCH:-main}
BASE=${BASE:-/docker/pinewars}
PORT=${PORT:-3008}
NODE_IMAGE=${NODE_IMAGE:-node:24-bookworm-slim}
STATE=$BASE/auto-deploy
LOG=$BASE/auto-deploy.log

mkdir -p "$STATE"
# One at a time: a build can outlast the timer, and deploy.sh takes this lock too.
exec 9>"$STATE/lock"
flock -n 9 || exit 0
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
# Waiting is said once per commit, not every two minutes.
once() { [ "$(cat "$STATE/said" 2>/dev/null)" = "$1" ] && return 0; echo "$1" > "$STATE/said"; shift; log "$@"; }

# 1. Where the branch is, and whether there's anything to do.
live=$(git ls-remote "$REPO" "refs/heads/$BRANCH" 2>/dev/null | cut -f1) || true
[ -n "$live" ] || exit 0 # GitHub can't be reached: try again next time
short=${live:0:9}
[ "$live" = "$(cat "$STATE/deployed" 2>/dev/null)" ] && exit 0
[ "$live" = "$(cat "$STATE/failed" 2>/dev/null)" ] && exit 0

[ -d "$STATE/src/objects" ] || git init -q --bare "$STATE/src"
if ! git -C "$STATE/src" fetch -q "$REPO" "+refs/heads/$BRANCH:refs/heads/$BRANCH" 2>> "$LOG"; then
  once "fetch $live" "couldn't fetch $short from GitHub; trying again"; exit 0
fi

# Someone may have run deploy.sh by hand: never swap what's up for something older.
running=$(curl -sf --max-time 5 "http://localhost:$PORT/build.json" | jq -r 'if .dirty then "" else (.commit // "") end' 2>/dev/null) || running=
if [ "$running" = "$live" ]; then echo "$live" > "$STATE/deployed"; log "$short is already up (deployed by hand)"; exit 0; fi
if [ -n "$running" ] && git -C "$STATE/src" merge-base --is-ancestor "$live" "$running" 2>/dev/null; then
  echo "$live" > "$STATE/deployed"; log "$short is older than what's up (${running:0:9}, deployed by hand); leaving that"; exit 0
fi

# 2. GitHub's tests on this commit (every push starts a run, so there's always one). Asked once they've passed, not
# every two minutes while it waits for players to leave (GitHub allows 60 questions an hour without a login).
if [ "$live" != "$(cat "$STATE/passed" 2>/dev/null)" ]; then
runs=$(curl -sf --max-time 15 -H 'Accept: application/vnd.github+json' "$API/commits/$live/check-runs?per_page=100") || {
  once "api $live" "couldn't ask GitHub about the tests on $short; trying again"; exit 0; }
bad=$(jq -r '[.check_runs[] | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "action_required" or .conclusion == "startup_failure") | .name] | unique | join(", ")' <<< "$runs")
if [ -n "$bad" ]; then echo "$live" > "$STATE/failed"; log "tests failed on $short ($bad); not deploying it"; exit 0; fi
pending=$(jq '[.check_runs[] | select(.status != "completed")] | length' <<< "$runs")
passed=$(jq '[.check_runs[] | select(.conclusion == "success")] | length' <<< "$runs")
if [ "$pending" != 0 ] || [ "$passed" = 0 ]; then once "tests $live" "$short: waiting for GitHub's tests"; exit 0; fi
echo "$live" > "$STATE/passed"
fi

# 3. Build it, ready to swap in. A failed build (npm down, say) is tried again after half an hour.
next=$STATE/next
if [ "$(cat "$next/commit" 2>/dev/null)" != "$live" ]; then
  if [ -f "$STATE/buildfail" ] && read -r fsha fat < "$STATE/buildfail" && [ "$fsha" = "$live" ] && [ $(( $(date +%s) - fat )) -lt 1800 ]; then exit 0; fi
  tail -c 1000000 "$LOG" > "$LOG.new" 2>/dev/null && mv "$LOG.new" "$LOG"
  log "building $short"
  build=$STATE/build
  rm -rf "$next" "$build"; mkdir -p "$build" "$next/app"
  git -C "$STATE/src" archive "$live" | tar -x -C "$build"
  if ! docker run --rm -v "$build:/src" -w /src -e PW_COMMIT="$live" "$NODE_IMAGE" \
      sh -c 'npm ci --no-audit --no-fund --loglevel=error && node tools/build.mjs' >> "$LOG" 2>&1; then
    echo "$live $(date +%s)" > "$STATE/buildfail"; rm -rf "$build" "$next"
    log "building $short failed; trying again in half an hour"; exit 0
  fi
  # The same files deploy.sh ships.
  (cd "$build" && cp -r server shared dist package.json package-lock.json Dockerfile .dockerignore "$next/app/" && cp deploy/docker-compose.yml "$next/")
  rm -rf "$build"
  echo "$live" > "$next/commit"
fi

# 4. Swap it in now, players or not (the log says how many were on).
players=$(curl -sf --max-time 5 "http://localhost:$PORT/health" | jq '.players // 0' 2>/dev/null) || players=0
log "deploying $short (${players:-0} player(s) on)"
cd "$BASE"
docker logs -t pinewars >> server.log 2>&1 || true # keep the old container's log (recreating it throws it away)
tail -c 2000000 server.log > server.log.new && mv server.log.new server.log
rm -rf app.old
if [ -d app ]; then cp -a app app.old; fi
if [ -f docker-compose.yml ]; then cp docker-compose.yml docker-compose.yml.old; fi
rm -rf app; cp -a "$next/app" app; cp "$next/docker-compose.yml" docker-compose.yml
start() { docker compose build -q >> "$LOG" 2>&1 && docker compose up -d >> "$LOG" 2>&1; }
healthy() { for _ in $(seq 1 15); do sleep 2; curl -sf --max-time 3 "http://localhost:$PORT/health" > /dev/null && return 0; done; return 1; }
if start && healthy && curl -sf --max-time 10 "http://localhost:$PORT/game.js" | cmp -s - app/dist/game.js; then
  echo "$live" > "$STATE/deployed"; rm -rf "$next"
  docker image prune -f > /dev/null 2>&1 || true
  log "$short is live"
else
  echo "$live" > "$STATE/failed"
  log "$short didn't come up right; putting the last one back. What it said:"
  docker logs --tail 40 pinewars >> "$LOG" 2>&1 || true
  if [ -d app.old ]; then rm -rf app; mv app.old app; fi
  if [ -f docker-compose.yml.old ]; then mv docker-compose.yml.old docker-compose.yml; fi
  if start && healthy; then log "back on the last one"; else log "THE LAST ONE DIDN'T COME BACK EITHER: the site is down"; fi
fi
