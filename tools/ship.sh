#!/usr/bin/env bash
# Ship: put what's on GitHub's main live, whenever it's ready, without waiting for anyone. It moves the `live` branch
# on GitHub forward; the server notices within two minutes, waits for GitHub's tests on it and for nobody to be
# playing, then deploys it (deploy/auto-deploy.sh).
#   tools/ship.sh              ship main as it is on GitHub
#   tools/ship.sh <commit>     ship main only up to <commit> (when newer work on main isn't ready to go)
#   tools/ship.sh --status     what's live, and what on main isn't yet
#   -n  show what would go, push nothing      -y  don't ask first      --no-wait  don't watch it go live
set -euo pipefail
SITE=https://pinewars.jrheaton.com
API=https://api.github.com/repos/innocent-smith/pinewars
cd "$(dirname "$0")/.."

dry=0 yes=0 status=0 wait=1 target=
for a in "$@"; do
  case $a in
    -n|--dry-run) dry=1 ;; -y|--yes) yes=1 ;; --status) status=1 ;; --no-wait) wait=0 ;;
    -h|--help) sed -n '2,9p' "$0" | cut -c3-; exit 0 ;;
    -*) echo "Unknown option $a (tools/ship.sh --help)"; exit 2 ;;
    *) target=$a ;;
  esac
done

json() { # json '<expression of j>': read JSON on stdin, print the expression (nothing if it can't)
  node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => { try { const v = Function("j", "return " + process.argv[1])(JSON.parse(s)); if (v != null) console.log(v); } catch {} });' "$1"
}
upnow() { curl -sf --max-time 10 "$SITE/build.json" | json 'j.commit || ""' || true; }
playing() { curl -sf --max-time 10 "$SITE/health" | json 'j.players' || true; }
tests() { # passed, running, none, failed (names), or unknown
  curl -sf --max-time 15 -H 'Accept: application/vnd.github+json' "$API/commits/$1/check-runs?per_page=100" | json '(() => {
    const r = j.check_runs, bad = r.filter((c) => ["failure", "timed_out", "action_required", "startup_failure"].includes(c.conclusion));
    if (bad.length) return "failed (" + [...new Set(bad.map((c) => c.name))].join(", ") + ")";
    if (r.some((c) => c.status !== "completed")) return "running";
    return r.some((c) => c.conclusion === "success") ? "passed" : "none";
  })()' || echo unknown
}
known() { [ -n "$1" ] && git cat-file -e "$1^{commit}" 2> /dev/null; }
list() { git log --no-merges --format='  %h  %<(14,trunc)%an %s' "$@" | cut -c1-120; }

git fetch -q origin '+refs/heads/main:refs/remotes/origin/main'
if git fetch -q origin '+refs/heads/live:refs/remotes/origin/live' 2> /dev/null; then cur=$(git rev-parse origin/live); else cur=; fi
up=$(upnow)

if [ $status = 1 ]; then
  if known "$up"; then echo "Live: $(git log -1 --format='%h %an: %s' "$up" | cut -c1-110)"
  else echo "Live: build $(curl -sf --max-time 10 "$SITE/build.json" | json 'j.build' || echo '?') (it doesn't say which commit: put up before ship.sh, or by hand with changes not committed)"; fi
  echo "Playing now: $(playing)"
  if [ -n "$cur" ] && [ "$cur" != "$up" ]; then echo "Shipped, not live yet: $(git log -1 --format='%h %s' "$cur" | cut -c1-100) (tests: $(tests "$cur"))"; fi
  base=${cur:-$up}
  if known "$base"; then
    n=$(git rev-list --count --no-merges "$base..origin/main")
    if [ "$n" = 0 ]; then echo "Nothing on main waiting to ship."; else echo "On main, not shipped yet ($n):"; list "$base..origin/main"; fi
  fi
  exit 0
fi

sha=$(git rev-parse --verify -q "${target:-origin/main}^{commit}") || { echo "No such commit: $target"; exit 2; }
if ! git merge-base --is-ancestor "$sha" origin/main; then echo "${sha:0:9} isn't on GitHub's main. Merge it into main first, then ship."; exit 2; fi
if [ -n "$cur" ]; then
  if [ "$cur" = "$sha" ]; then echo "${sha:0:9} is already shipped. (tools/ship.sh --status says whether it's live.)"; exit 0; fi
  if git merge-base --is-ancestor "$sha" "$cur"; then echo "live is already past ${sha:0:9}: nothing to ship."; exit 0; fi
  if ! git merge-base --is-ancestor "$cur" "$sha"; then
    echo "live (${cur:0:9}) has commits that aren't in ${sha:0:9}: something not on main was shipped. Sort that out together first."; exit 1
  fi
  from=$cur
elif known "$up" && git merge-base --is-ancestor "$up" "$sha"; then from=$up
else from=; fi

echo "Shipping ${sha:0:9} to $SITE. Going out:"
if [ -n "$from" ]; then list "$from..$sha"; else list -1 "$sha"; echo "  (and whatever else isn't live yet: the site doesn't say which commit it's on)"; fi
t=$(tests "$sha")
case $t in
  passed) echo "GitHub's tests passed on it." ;;
  failed*) echo "GitHub's tests $t on it. Not shipping it: the server wouldn't deploy it anyway."; exit 1 ;;
  unknown) echo "(Couldn't ask GitHub about its tests. The server checks them before deploying.)" ;;
  *) echo "GitHub's tests are still running on it; the server waits for them." ;;
esac
if [ $dry = 1 ]; then echo "(Dry run: nothing shipped.)"; exit 0; fi
if [ $yes = 0 ] && [ -t 0 ]; then
  printf 'Ship it? [y/N] '; read -r ok
  case $ok in y|Y|yes) ;; *) echo "Not shipped."; exit 0 ;; esac
fi
git push -q origin "$sha:refs/heads/live" || { echo "GitHub turned it down: has someone shipped meanwhile? Run it again."; exit 1; }
echo "Shipped. The server picks it up within two minutes, waits for the tests and for nobody to be playing, then deploys it."
[ $wait = 1 ] || exit 0

echo "Watching for it to go live (Ctrl-C stops watching; it still goes)..."
end=$(( $(date +%s) + 900 )) said=
while [ "$(date +%s)" -lt $end ]; do
  sleep 15
  up=$(upnow)
  if [ "$up" = "$sha" ] || { known "$up" && git merge-base --is-ancestor "$sha" "$up"; }; then echo "Live: ${sha:0:9} is up on $SITE."; exit 0; fi
  p=$(playing)
  if [ -n "$p" ] && [ "$p" != 0 ] && [ "$p" != "$said" ]; then echo "  $p playing right now: it goes once they've left."; fi
  said=$p
done
echo "Not live after 15 minutes. It still goes once the tests have passed and nobody's playing: tools/ship.sh --status to check."
echo "If nobody's playing and it never goes, the server's notes say why: /docker/pinewars/auto-deploy.log in CT 105."
