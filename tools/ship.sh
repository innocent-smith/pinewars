#!/usr/bin/env bash
# What's live on the site, and what on GitHub's main isn't yet. There's nothing to run to ship any more: merging into
# main (or pushing to it) IS the go-ahead (Jake, 2026-12-07). The server checks main every two minutes and deploys it
# once GitHub's tests have passed on it and nobody is playing (deploy/auto-deploy.sh).
#   tools/ship.sh     (or tools/ship.sh --status, the same)
set -euo pipefail
SITE=https://pinewars.jrheaton.com
API=https://api.github.com/repos/innocent-smith/pinewars
cd "$(dirname "$0")/.."
case ${1:-} in -h|--help) sed -n '2,5p' "$0" | cut -c3-; exit 0 ;; esac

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
main=$(git rev-parse origin/main)
up=$(upnow)

if known "$up"; then echo "Live: $(git log -1 --format='%h %an: %s' "$up" | cut -c1-110)"
else echo "Live: build $(curl -sf --max-time 10 "$SITE/build.json" | json 'j.build' || echo '?') (it doesn't say which commit: deployed by hand with changes not committed)"; fi
echo "Playing now: $(playing)"
if [ "$up" = "$main" ]; then echo "Main is live."; exit 0; fi
if known "$up"; then
  n=$(git rev-list --count --no-merges "$up..origin/main")
  echo "On main, not live yet ($n), going out together (tests: $(tests "$main")):"; list "$up..origin/main"
fi
echo "It goes once the tests have passed and nobody's playing. If it never goes, the server's notes say why:"
echo "/docker/pinewars/auto-deploy.log in CT 105."
