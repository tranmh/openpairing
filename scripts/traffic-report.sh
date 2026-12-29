#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Traffic report: run GoAccess over the prod Caddy access logs and save a
# self-contained HTML report locally.
#
# Unlike Umami (client-side script — humans with JS only), this sees EVERY
# request including bots and crawlers, which is what you want when
# Cloudflare's "unique visitors" number looks suspicious. Log retention is
# 14 days / 3×100 MiB (Caddyfile roll_keep_for / roll_keep), so the report
# covers at most that window.
#
# Runs GoAccess in a throwaway container ON PROD (image allinurl/goaccess,
# ~10 MB, pulled on first use) so the logs never leave the box uncompressed;
# only the finished HTML travels back over ssh.
#
# Usage: scripts/traffic-report.sh [output.html]
#   default output: /tmp/openpairing-traffic-report.html
#        scripts/traffic-report.sh --bots [hours]
#   prints a plain-text bot summary instead (scripts/traffic-bots.py, run on
#   prod with python3): top user agents, paths, countries, how many client IPs
#   sent a single request (residential-proxy scrapers), render seconds per
#   path, requests per hour. hours = only the last N hours (default: the
#   whole retained log). Use it to check the Cloudflare bot rules' effect.
# ──────────────────────────────────────────────────────────
set -euo pipefail

REMOTE_HOST="root@openpairing01"

if [[ "${1:-}" == "--bots" ]]; then
  HOURS="${2:-}"
  if [[ -n "$HOURS" && ! "$HOURS" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
    echo "hours must be a number: $HOURS" >&2
    exit 2
  fi
  ssh -o BatchMode=yes -o ConnectTimeout=15 "$REMOTE_HOST" python3 - $HOURS \
    < "$(dirname "$0")/traffic-bots.py"
  exit 0
fi
OUT="${1:-/tmp/openpairing-traffic-report.html}"

ssh -o BatchMode=yes -o ConnectTimeout=15 "$REMOTE_HOST" bash -s <<'REMOTE' > "$OUT"
set -euo pipefail
VOLUME="swiss-manager_caddy_logs"
if ! docker volume inspect "$VOLUME" >/dev/null 2>&1; then
  echo "Volume $VOLUME not found — has the Caddy access-log change been deployed?" >&2
  exit 1
fi
# Current log + rotated ones (Caddy gzips rolled files). GoAccess writes the
# HTML to a file inside the container (it infers the format from the .html
# extension — /dev/stdout has none), then we cat it to stdout → local file.
docker run --rm -v "$VOLUME":/logs:ro --entrypoint /bin/sh allinurl/goaccess -c '
  ( cat /logs/access*.log 2>/dev/null
    for f in /logs/access*.log.gz; do [ -e "$f" ] && zcat "$f"; done
  ) | goaccess - --log-format=CADDY -o /tmp/report.html && cat /tmp/report.html'
REMOTE

echo "Report written to $OUT — open it in a browser." >&2
