#!/usr/bin/env bash
# Deploy pinewars.jrheaton.com to LXC 105, port 3008.
# Builds the client here (three.js + esbuild live only on this box), then ships the server, shared rules
# and the built dist/ to 105, where Docker builds a small node:24-alpine image with just `ws`.
set -euo pipefail

LXC=105
BASE=/docker/pinewars
PORT=3008
TARBALL=/tmp/pinewars-deploy.tar.gz

cd "$(dirname "$0")"

# Deploy only a copy that has everything on GitHub's main: one missing commits there would put an older game live
# and take merged work off the site (a deploy built before pulling once left out a merged pull request).
# SKIP_GITHUB_CHECK=1 goes ahead anyway.
if [ "${SKIP_GITHUB_CHECK:-0}" != 1 ]; then
  if ! git fetch -q origin main; then echo "Couldn't reach GitHub to check this copy is up to date; not deploying. SKIP_GITHUB_CHECK=1 to go ahead."; exit 3; fi
  BEHIND=$(git rev-list --count HEAD..origin/main)
  if [ "$BEHIND" -gt 0 ]; then echo "This copy is missing $BEHIND commit(s) that are on GitHub's main; not deploying. Pull them first (git pull), or SKIP_GITHUB_CHECK=1 to go ahead."; exit 3; fi
fi

# Never cut off a battle: a deploy restarts the server. FORCE=1 goes ahead anyway.
PLAYING=$(ssh pve "pct exec $LXC -- curl -sf http://localhost:$PORT/health" 2>/dev/null | grep -o '"players":[0-9]*' | cut -d: -f2 || true)
if [ "${PLAYING:-0}" -gt 0 ] && [ "${FORCE:-0}" != 1 ]; then echo "$PLAYING player(s) connected right now; not deploying. FORCE=1 to go ahead."; exit 2; fi

echo "==> Building client"
node tools/build.mjs

echo "==> Packaging"
STAGE=$(mktemp -d)
mkdir -p "$STAGE/app"
cp -r server shared dist package.json package-lock.json Dockerfile .dockerignore "$STAGE/app/"
cp deploy/docker-compose.yml "$STAGE/"
tar -czf "$TARBALL" -C "$STAGE" .
rm -rf "$STAGE"

echo "==> Copying to CT $LXC"
scp -q "$TARBALL" pve:/tmp/pinewars-deploy.tar.gz
ssh pve "
  pct push $LXC /tmp/pinewars-deploy.tar.gz /tmp/pinewars-deploy.tar.gz &&
  pct exec $LXC -- bash -c '
    set -e
    mkdir -p $BASE/auto-deploy
    # Not while the self-deploy (deploy/auto-deploy.sh) is swapping a build in.
    if command -v flock > /dev/null; then exec 9> $BASE/auto-deploy/lock; flock -w 600 9; fi
    # Keep one previous copy of the app to roll back to.
    rm -rf $BASE/app.old
    if [ -d $BASE/app ]; then cp -a $BASE/app $BASE/app.old; fi
    rm -rf $BASE/app
    tar -xzf /tmp/pinewars-deploy.tar.gz -C $BASE
    rm -f /tmp/pinewars-deploy.tar.gz
    cd $BASE && docker compose build -q
    # Keep the old container log (recreating it would throw it away).
    docker logs -t pinewars >> $BASE/server.log 2>&1 || true
    tail -c 2000000 $BASE/server.log > $BASE/server.log.new && mv $BASE/server.log.new $BASE/server.log
    docker compose up -d
  '
  rm -f /tmp/pinewars-deploy.tar.gz
"
rm -f "$TARBALL"

echo "==> Checking"
for i in 1 2 3 4 5 6 7 8 9 10; do
  if ssh pve "pct exec $LXC -- curl -sf http://localhost:$PORT/health" >/dev/null 2>&1; then echo "    health ok"; break; fi
  sleep 2
  if [ "$i" = 10 ]; then echo "    HEALTH CHECK FAILED. Logs:"; ssh pve "pct exec $LXC -- docker logs --tail 40 pinewars"; exit 1; fi
done
# The page 105 serves must be the one just built.
ssh pve "pct exec $LXC -- curl -sf http://localhost:$PORT/game.js" | cmp -s - dist/game.js && echo "    game.js matches the build" || { echo "    game.js on 105 differs from dist/game.js"; exit 1; }
