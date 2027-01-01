#!/bin/bash
# Monthly FIDE Elo sync — run without parameters:
#   scripts/elo_fetch_monthly.sh
#
# ratings.fide.com blocks both prod's IP and this machine's home IP, so the
# FIDE downloads go through the local Tor SOCKS proxy (--proxy). The upload
# to prod goes through the SSH tunnel (--tunnel) and never touches Tor.
# FIDE_IMPORT_SECRET is read from the repo's .env.
#
# Prerequisite: Tor installed and running (sudo apt install tor; it starts
# as a system service listening on 127.0.0.1:9050).
#
# Overrides (optional):
#   ELO_FETCH_PROXY   proxy URL (default: socks5h://127.0.0.1:9050)
# Any extra flags are forwarded to elo_fetch.sh (e.g. --types blitz, --force).

set -uo pipefail

cd "$(dirname "$0")/.." || exit 1

PROXY="${ELO_FETCH_PROXY:-socks5h://127.0.0.1:9050}"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2; }

# ─── Prereq: FIDE_IMPORT_SECRET in .env ──
if [ ! -f .env ]; then
  log "ERROR: .env not found in $(pwd)"
  exit 1
fi
secret_line="$(grep -m1 '^FIDE_IMPORT_SECRET=' .env || true)"
if [ -z "${secret_line#FIDE_IMPORT_SECRET=}" ]; then
  log "ERROR: FIDE_IMPORT_SECRET is missing or empty in $(pwd)/.env"
  exit 1
fi
export $(printf '%s\n' "$secret_line" | xargs)

# ─── Prereq: Tor ──
if ! command -v tor >/dev/null 2>&1; then
  log "ERROR: tor is not installed. Install it with: sudo apt install tor"
  exit 1
fi

# host:port from the proxy URL (strip scheme, credentials, trailing path).
hostport="${PROXY#*://}"
hostport="${hostport##*@}"
hostport="${hostport%%/*}"
proxy_host="${hostport%:*}"
proxy_port="${hostport##*:}"

if ! timeout 5 bash -c "exec 3<>/dev/tcp/${proxy_host}/${proxy_port}" 2>/dev/null; then
  log "ERROR: nothing is listening on ${proxy_host}:${proxy_port} — Tor is not running."
  log "       Start it with: sudo systemctl start tor"
  exit 1
fi

# Tor can be listening but not yet bootstrapped (or its circuits broken):
# prove it can actually reach FIDE before starting the long run.
if ! curl -fsS -o /dev/null -r 0-1023 -m 90 --proxy "$PROXY" \
    https://ratings.fide.com/download/standard_rating_list_xml.zip; then
  log "ERROR: cannot reach ratings.fide.com through Tor ($PROXY)."
  log "       Check: systemctl status tor   /   journalctl -u tor@default -n 50"
  exit 1
fi
log "Tor OK: ratings.fide.com reachable via $PROXY"

exec scripts/elo_fetch.sh --tunnel --proxy "$PROXY" "$@"
