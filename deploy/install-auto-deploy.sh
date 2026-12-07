#!/usr/bin/env bash
# Installs the self-deploy (auto-deploy.sh and its two-minute timer) into CT 105, from a box that can reach pve,
# like deploy.sh. Run it once, and again after any change to auto-deploy.sh or its timer: the server never updates
# the script itself. It puts git and jq into the container if they're missing.
set -euo pipefail

LXC=105
FILES="auto-deploy.sh pinewars-deploy.service pinewars-deploy.timer"
cd "$(dirname "$0")"

for f in $FILES; do scp -q "$f" "pve:/tmp/$f"; done
ssh pve "
  set -e
  pct push $LXC /tmp/auto-deploy.sh /docker/pinewars/auto-deploy.sh --perms 755
  pct push $LXC /tmp/pinewars-deploy.service /etc/systemd/system/pinewars-deploy.service
  pct push $LXC /tmp/pinewars-deploy.timer /etc/systemd/system/pinewars-deploy.timer
  cd /tmp && rm -f $FILES
  pct exec $LXC -- bash -c '
    set -e
    for c in git jq curl flock; do command -v \$c > /dev/null || NEED=1; done
    if [ -n \"\${NEED:-}\" ]; then apt-get update -qq && apt-get install -y -qq git jq curl util-linux > /dev/null; fi
    systemctl daemon-reload
    systemctl enable --now pinewars-deploy.timer
    systemctl list-timers pinewars-deploy.timer --no-pager
  '
"
echo "Installed. It puts GitHub's main live within a few minutes of each merge, once the tests pass, even with people playing. Its notes: /docker/pinewars/auto-deploy.log in CT $LXC."
