#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Site heartbeat — hourly external check of the public frontpage.
#
# Runs inside the db-backup container (reuses its crond, curl and msmtp —
# see docker-compose.yml). Emails the admin when:
#   • the frontpage is unreachable (curl transport error → code 000)
#   • the HTTP status (after redirects) is not 200
#   • the response IS 200 but the body rendered the error boundary
#     (src/app/error.tsx). A server component that throws mid-stream still
#     produces HTTP 200 with "Etwas ist schiefgelaufen" / "Something went
#     wrong" as the visible page — a plain status check misses exactly the
#     failure mode this heartbeat exists for.
#
# Marker-matching gotcha: the HEALTHY page embeds the entire next-intl
# message bundle as escaped JSON, so the error strings are ALWAYS present
# in the body as \"title\":\"Etwas ist schiefgelaufen\". Only the rendered
# form — the string as element text, i.e. >marker< — means the error page
# was actually shown. Never grep for the bare phrase.
#
# Environment variables:
#   HEARTBEAT_URL              — page to check (default: https://openpairing.org/)
#   ADMIN_NOTIFICATION_EMAIL   — recipient (unset → alert only logged)
#   SMTP_HOST/PORT/USER/PASS   — msmtp relay (no SMTP_HOST → alert only logged)
#   EMAIL_FROM                 — From address (default: noreply@openpairing2.local)
#
# Test seam: site-heartbeat.sh --evaluate <http_code> <body_file>
#   Runs the health decision + alert path without curl; with TEST_MODE=1 the
#   alert prints "ALERT: <subject>" to stderr instead of mailing (same seam
#   as db-backup.sh / oom-watcher.sh). Exit 0 healthy, 1 unhealthy.
#   Used by scripts/__tests__/site-heartbeat.test.sh.
# ──────────────────────────────────────────────────────────

set -uo pipefail

HEARTBEAT_URL="${HEARTBEAT_URL:-https://openpairing.org/}"
ADMIN_EMAIL="${ADMIN_NOTIFICATION_EMAIL:-}"
EMAIL_FROM="${EMAIL_FROM:-noreply@openpairing2.local}"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# ── Alert delivery: msmtp in real mode, "ALERT:" in TEST_MODE ───────────
send_alert() {
  local subject="$1" body="$2"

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

  local port="${SMTP_PORT:-587}"
  local tls_block="tls on
tls_starttls on"
  if [ "$port" = "465" ]; then
    tls_block="tls on
tls_starttls off"
  fi
  local auth_block=""
  if [ -n "${SMTP_USER:-}" ] && [ -n "${SMTP_PASS:-}" ]; then
    auth_block="auth on
user ${SMTP_USER}
password ${SMTP_PASS}"
  fi

  local conf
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
  local rc=$?
  rm -f "$conf"
  return $rc
}

# ── Pure health decision ────────────────────────────────────────────────
# evaluate <http_code> <body_file> — echoes a failure reason; no output
# means healthy.
evaluate() {
  local code="$1" body_file="$2"

  if [ "$code" != "200" ]; then
    if [ "$code" = "000" ]; then
      echo "site unreachable (connection/TLS/timeout failure)"
    else
      echo "HTTP status $code (expected 200)"
    fi
    return 0
  fi

  # Rendered error boundary: the marker as element text (>…<). The escaped
  # JSON form \"…\" from the i18n bundle is present on every healthy page
  # and must NOT trigger.
  if grep -q '>Etwas ist schiefgelaufen<' "$body_file" \
    || grep -q '>Something went wrong<' "$body_file"; then
    echo "HTTP 200, but the page rendered the error boundary (error.tsx)"
    return 0
  fi

  # Next.js' built-in fallback when even the error boundary can't render
  # ("Application error: a server-side/client-side exception has occurred").
  # This phrase is not part of the i18n bundle, so a bare match is safe.
  if grep -q 'Application error: a' "$body_file"; then
    echo "HTTP 200, but the page shows Next.js' default error screen"
    return 0
  fi
}

# ── Fire the alert for a failure reason ─────────────────────────────────
report_failure() {
  local reason="$1" code="$2" body_file="$3" extra="${4:-}"

  log "Heartbeat FAILED: $reason"

  local excerpt=""
  if [ -s "$body_file" ]; then
    excerpt="$(head -c 500 "$body_file")"
  fi

  local body="Hourly site heartbeat failed at $(date -u '+%Y-%m-%dT%H:%M:%SZ').

URL:    ${HEARTBEAT_URL}
Status: ${code}
Reason: ${reason}
${extra:+
Curl error:
${extra}
}
First 500 bytes of the response body:
${excerpt:-(empty)}

Check the app/caddy containers on openpairing01:
  docker compose --profile prod ps
  docker logs --tail=100 openpairing2_app

This alert was emitted by scripts/site-heartbeat.sh (hourly cron in the
db-backup container). It repeats every hour until the page is healthy.
"
  if ! send_alert "[OpenPairing] Site heartbeat FAILED: ${reason}" "$body"; then
    log "Alert delivery failed. Next hourly run will retry."
  fi
}

# ── --evaluate seam: decision + alert path, no curl ─────────────────────
if [ "${1:-}" = "--evaluate" ]; then
  [ $# -eq 3 ] || { echo "usage: $0 --evaluate <http_code> <body_file>" >&2; exit 2; }
  REASON="$(evaluate "$2" "$3")"
  if [ -n "$REASON" ]; then
    report_failure "$REASON" "$2" "$3"
    exit 1
  fi
  exit 0
fi

# ── Production: fetch, evaluate, alert ──────────────────────────────────
BODY_FILE="$(mktemp)"
CURL_ERR="$(mktemp)"
cleanup() { rm -f "$BODY_FILE" "$CURL_ERR"; }
trap cleanup EXIT

# -w prints 000 on transport failure, so HTTP_CODE is always set; curl's
# non-zero exit is diagnosed via its stderr in the alert mail.
HTTP_CODE="$(curl -sS -m 30 -L --max-redirs 5 -o "$BODY_FILE" \
  -w '%{http_code}' "$HEARTBEAT_URL" 2>"$CURL_ERR")" || true
HTTP_CODE="${HTTP_CODE:-000}"

REASON="$(evaluate "$HTTP_CODE" "$BODY_FILE")"
if [ -z "$REASON" ]; then
  log "OK: $HEARTBEAT_URL → $HTTP_CODE"
  exit 0
fi

report_failure "$REASON" "$HTTP_CODE" "$BODY_FILE" "$(cat "$CURL_ERR" 2>/dev/null)"
exit 1
