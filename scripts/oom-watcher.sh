#!/bin/sh
# ──────────────────────────────────────────────────────────
# OOM watcher — tails the app container's logs and emails on V8 OOM.
#
# In-process notifyAdmin can't survive a heap-limit abort: V8 calls abort()
# and the JS runtime is gone before any catch / process.on can run. This
# sidecar watches the app's stdout from outside the dying process.
#
# Triggers on (single fingerprint, single email per OOM episode):
#   • "FATAL ERROR: Reached heap limit"        — V8 self-abort
#   • "JavaScript heap out of memory"          — alternate V8 phrasing
#
# Bare "Aborted (core dumped)" is NOT a trigger because it follows the
# heap-limit FATAL on real OOMs (would double-alert) and can also be
# emitted by non-OOM SIGABRTs (assertion failure, segfault → abort).
#
# Dedup: at most one alert per OOM_DEDUP_WINDOW_MINUTES (default 60).
# Without it, a crash-loop floods the inbox.
#
# Env (all optional except SMTP_HOST when you want delivery):
#   APP_CONTAINER              — name of the container to watch (default: openpairing2_app)
#   ADMIN_NOTIFICATION_EMAIL   — recipient (unset → alert only logged)
#   SMTP_HOST/PORT/USER/PASS   — msmtp relay
#   EMAIL_FROM                 — From address (default: noreply@openpairing2.local)
#   OOM_DEDUP_WINDOW_MINUTES   — suppress repeats within this window (default: 60)
#   STATE_DIR                  — where dedup timestamps live (default: /var/lib/oom-watcher)
#
# Test mode: `oom-watcher.sh --test` reads stdin, processes each line via
# the same matcher, and emits "ALERT: <line>" on stderr instead of mailing.
# Used by scripts/__tests__/oom-watcher.test.sh.
# ──────────────────────────────────────────────────────────

set -u
# pipefail catches `docker logs ... | while read` failing partway through.
# Supported by busybox ash (Alpine), bash, dash ≥ 0.5.10. Fall through if not.
(set -o pipefail) 2>/dev/null && set -o pipefail

OOM_FINGERPRINT="oom"
APP_CONTAINER="${APP_CONTAINER:-openpairing2_app}"
ADMIN_EMAIL="${ADMIN_NOTIFICATION_EMAIL:-}"
EMAIL_FROM="${EMAIL_FROM:-noreply@openpairing2.local}"
DEDUP_WINDOW_MIN="${OOM_DEDUP_WINDOW_MINUTES:-60}"
STATE_DIR="${STATE_DIR:-/var/lib/oom-watcher}"

mkdir -p "$STATE_DIR"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# ── Pure matcher: 0 if the line is an OOM trigger, 1 otherwise ─────────
is_oom_line() {
  case "$1" in
    *"FATAL ERROR"*"heap limit"*) return 0 ;;
    *"JavaScript heap out of memory"*) return 0 ;;
  esac
  return 1
}

# ── Dedup state (file mtime per fingerprint) ───────────────────────────
recently_alerted() {
  fp_file="$STATE_DIR/$1"
  [ -f "$fp_file" ] || return 1
  age_seconds=$(( $(date +%s) - $(stat -c %Y "$fp_file" 2>/dev/null || echo 0) ))
  [ "$age_seconds" -lt "$(( DEDUP_WINDOW_MIN * 60 ))" ]
}

mark_alerted() {
  : > "$STATE_DIR/$1"
}

# ── Alert delivery: msmtp in real mode, "ALERT:" in --test mode ────────
send_alert() {
  subject="$1"
  body="$2"

  if [ "${TEST_MODE:-0}" = "1" ]; then
    printf 'ALERT: %s\n' "$subject" >&2
    return 0
  fi

  if ! command -v msmtp >/dev/null 2>&1; then
    log "msmtp not installed; alert dropped."
    return 1
  fi
  if [ -z "${SMTP_HOST:-}" ]; then
    log "SMTP_HOST not set; alert dropped."
    return 1
  fi
  if [ -z "$ADMIN_EMAIL" ]; then
    log "ADMIN_NOTIFICATION_EMAIL not set; alert dropped."
    return 1
  fi

  port="${SMTP_PORT:-587}"
  if [ "$port" = "465" ]; then
    tls_block="tls on
tls_starttls off"
  else
    tls_block="tls on
tls_starttls on"
  fi

  auth_block=""
  if [ -n "${SMTP_USER:-}" ] && [ -n "${SMTP_PASS:-}" ]; then
    auth_block="auth on
user ${SMTP_USER}
password ${SMTP_PASS}"
  fi

  conf="$(mktemp)"
  cat > "$conf" <<EOF
defaults
$tls_block
account default
host ${SMTP_HOST}
port ${port}
from ${EMAIL_FROM}
$auth_block
EOF

  {
    printf 'From: %s\n' "$EMAIL_FROM"
    printf 'To: %s\n' "$ADMIN_EMAIL"
    printf 'Subject: %s\n' "$subject"
    printf 'Content-Type: text/plain; charset=utf-8\n'
    printf '\n%s\n' "$body"
  } | msmtp -C "$conf" "$ADMIN_EMAIL"
  rc=$?
  rm -f "$conf"
  return $rc
}

# ── Apply dedup, build body, fire send_alert ───────────────────────────
trigger_alert() {
  matched_line="$1"

  if recently_alerted "$OOM_FINGERPRINT"; then
    log "Suppressed duplicate within ${DEDUP_WINDOW_MIN}min window."
    return 0
  fi

  log "OOM detected: $matched_line"

  body="V8 OOM observed in container ${APP_CONTAINER} at $(date -u '+%Y-%m-%dT%H:%M:%SZ').

Triggering line:
${matched_line}

The app process aborted; in-process notifyAdmin could not run because V8
called abort() before any JS handler could fire. The container will be
restarted by Docker's restart policy.

Investigate the work being done before the abort — typically the DWZ sync
or another large parse. Bump --max-old-space-size or stream the parser if
the heap headroom is the actual cause.

This alert was emitted by scripts/oom-watcher.sh. Dedup window: ${DEDUP_WINDOW_MIN}min.
"

  if send_alert "[OpenPairing] V8 OOM in ${APP_CONTAINER}" "$body"; then
    mark_alerted "$OOM_FINGERPRINT"
  else
    log "Alert delivery failed. Will retry on next OOM."
  fi
}

# ── Per-line dispatch (the testable unit) ──────────────────────────────
process_line() {
  if is_oom_line "$1"; then
    trigger_alert "$1"
  fi
}

# ── --test mode: process stdin, no docker, no mail ─────────────────────
if [ "${1:-}" = "--test" ]; then
  TEST_MODE=1
  while IFS= read -r line; do
    process_line "$line"
  done
  exit 0
fi

# ── Production: wait for app, then tail forever ────────────────────────
while ! docker inspect "$APP_CONTAINER" >/dev/null 2>&1; do
  log "Waiting for container ${APP_CONTAINER}..."
  sleep 5
done

log "Watching ${APP_CONTAINER} (dedup ${DEDUP_WINDOW_MIN}min, mail to ${ADMIN_EMAIL:-nobody, ADMIN_NOTIFICATION_EMAIL not set})."

# --tail=50 replays the last few lines so an OOM that fired during the
# watcher's own restart is still seen. Persistent dedup volume suppresses
# repeats. 2>&1 because Node writes the FATAL line to stderr.
docker logs -f --tail=50 "$APP_CONTAINER" 2>&1 | while IFS= read -r line; do
  process_line "$line"
done

# If we get here, `docker logs -f` exited (container was removed). Restart
# policy on the compose service handles re-launching us.
log "docker logs stream ended; exiting for supervisor restart."
