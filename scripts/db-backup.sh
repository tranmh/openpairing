#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# PostgreSQL backup script
#
# Designed to run inside the db-backup Docker container.
# Can also run standalone with proper env vars.
#
# Environment variables:
#   PGHOST                     — PostgreSQL host (default: db)
#   PGPORT                     — PostgreSQL port (default: 5432)
#   PGUSER                     — PostgreSQL user (default: openpairing2)
#   PGPASSWORD                 — PostgreSQL password
#   PGDATABASE                 — Database name (default: openpairing2)
#   BACKUP_DIR                 — Where to store dumps (default: /backups)
#   BACKUP_RETENTION_DAYS      — Delete dumps older than N days (default: 30)
#   BACKUP_EXCLUDE_TABLE_DATA  — Comma/space-separated table names whose ROWS are
#                                skipped in the dump (schema is kept, so restores
#                                stay migration-consistent). For bulk data that is
#                                re-importable from external sources (rating lists,
#                                legacy DWZ ETL) — see docker-compose.yml for the
#                                production list. Names are case-sensitive.
#   APP_URL                    — Base URL the app exposes (default: http://app:3000)
#   BACKUP_STATUS_SECRET       — Bearer token for /api/internal/backup-status
#   ADMIN_NOTIFICATION_EMAIL   — Fallback recipient if HTTP POST fails (unset → no fallback mail)
#   SMTP_HOST/PORT/USER/PASS   — Used by msmtp fallback when the app is unreachable
#   EMAIL_FROM                 — From address for msmtp fallback
# ──────────────────────────────────────────────────────────

set -uo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
BACKUP_EXCLUDE_TABLE_DATA="${BACKUP_EXCLUDE_TABLE_DATA:-}"

# Build pg_dump args from the exclusion list. Each name is wrapped in double
# quotes inside the pattern — pg_dump lowercases unquoted patterns, and the
# Prisma tables are camel-case ("LegacyDwzGame").
DUMP_ARGS=()
IFS=', ' read -r -a _exclude_tables <<<"$BACKUP_EXCLUDE_TABLE_DATA"
for _t in ${_exclude_tables[@]+"${_exclude_tables[@]}"}; do
  [ -n "$_t" ] && DUMP_ARGS+=("--exclude-table-data=\"$_t\"")
done
APP_URL="${APP_URL:-http://app:3000}"
ADMIN_EMAIL="${ADMIN_NOTIFICATION_EMAIL:-}"
EMAIL_FROM="${EMAIL_FROM:-noreply@openpairing2.local}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILENAME="openpairing2_${TIMESTAMP}.sql.gz"
ERR_LOG="$(mktemp)"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

cleanup() {
  rm -f "$ERR_LOG"
}
trap cleanup EXIT

# JSON-string-escape stdin → stdout (works for control chars and quotes).
json_escape() {
  python3 -c 'import json, sys; sys.stdout.write(json.dumps(sys.stdin.read()))' 2>/dev/null \
    || awk 'BEGIN{printf "\""} {gsub(/\\/,"\\\\"); gsub(/"/,"\\\""); gsub(/\r/,""); gsub(/\t/,"\\t"); printf "%s\\n", $0} END{printf "\""}'
}

# Send a status payload to /api/internal/backup-status. Returns 0 on HTTP 2xx, 1 otherwise.
post_status() {
  local status="$1" payload="$2"
  if [ -z "${BACKUP_STATUS_SECRET:-}" ]; then
    log "BACKUP_STATUS_SECRET not set; skipping HTTP status post."
    return 1
  fi
  local code
  code=$(curl -fsS -m 30 -o /dev/null -w "%{http_code}" \
    -X POST \
    -H "Authorization: Bearer ${BACKUP_STATUS_SECRET}" \
    -H "Content-Type: application/json" \
    -d "$payload" \
    "${APP_URL}/api/internal/backup-status" || echo "000")
  case "$code" in
    2*) return 0 ;;
    *) log "HTTP backup-status post returned $code"; return 1 ;;
  esac
}

# Send an admin email directly via msmtp (fallback when the app is down).
send_msmtp_alert() {
  local subject="$1" body="$2"
  if ! command -v msmtp >/dev/null 2>&1; then
    log "msmtp not installed; cannot send fallback alert."
    return 1
  fi
  if [ -z "${SMTP_HOST:-}" ]; then
    log "SMTP_HOST not set; cannot send fallback alert."
    return 1
  fi
  if [ -z "$ADMIN_EMAIL" ]; then
    log "ADMIN_NOTIFICATION_EMAIL not set; cannot send fallback alert."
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
    printf "From: %s\n" "$EMAIL_FROM"
    printf "To: %s\n" "$ADMIN_EMAIL"
    printf "Subject: %s\n" "$subject"
    printf "Content-Type: text/plain; charset=utf-8\n"
    printf "\n%s\n" "$body"
  } | msmtp -C "$conf" "$ADMIN_EMAIL" 2>>"$ERR_LOG"
  local rc=$?
  rm -f "$conf"
  return $rc
}

# Always-on best-effort notification path: try HTTP first, then msmtp.
notify_failure() {
  local err_excerpt="$1"
  local payload
  payload=$(printf '{"status":"failure","filename":%s,"error":%s}' \
    "$(printf '%s' "$FILENAME" | json_escape)" \
    "$(printf '%s' "$err_excerpt" | json_escape)")
  if post_status "failure" "$payload"; then
    log "Reported failure via HTTP."
    return 0
  fi
  log "HTTP failure-report failed; falling back to msmtp."
  if send_msmtp_alert "[OpenPairing] DB backup failed" \
      "DB backup script failed at $(date -u '+%Y-%m-%dT%H:%M:%SZ')

Filename: $FILENAME
Host: ${PGHOST:-db}
Database: ${PGDATABASE:-openpairing2}

Last error output:
$err_excerpt"; then
    log "Reported failure via msmtp."
  else
    log "BOTH notification channels failed. Local error log: $ERR_LOG"
  fi
}

# Returns 0 if a heartbeat secret is configured, 1 otherwise. When missing it
# fires a loud admin alert so an unmonitored backup never passes silently:
# "ALERT:" to stderr in TEST_MODE (consumed by the test suite), msmtp otherwise.
# A missing secret breaks *monitoring*, not the dump itself, so callers still
# take the backup and only flip the final exit code.
check_status_secret() {
  if [ -n "${BACKUP_STATUS_SECRET:-}" ]; then
    return 0
  fi
  local subject="[OpenPairing] DB backup heartbeat UNMONITORED — BACKUP_STATUS_SECRET not set"
  if [ "${TEST_MODE:-0}" = "1" ]; then
    printf 'ALERT: %s\n' "$subject" >&2
    return 1
  fi
  log "$subject"
  send_msmtp_alert "$subject" \
"BACKUP_STATUS_SECRET is not set in the db-backup container, so successful
backups cannot record a heartbeat at ${APP_URL}/api/internal/backup-status.

The nightly watchdog will report BACKUP_MISSING until this is fixed. The dump
itself still runs and is written to ${BACKUP_DIR}, but it is UNMONITORED.

Fix: ensure BACKUP_STATUS_SECRET is present in .env, then recreate the
container so it picks up the new environment:
  docker compose --profile prod up -d --force-recreate db-backup" \
    || log "Could not send unmonitored-backup alert."
  return 1
}

# Config-preflight entrypoint: verify the heartbeat secret without taking a
# dump. Used by scripts/__tests__/db-backup.test.sh and runnable ad-hoc.
if [ "${1:-}" = "--check-config" ]; then
  if check_status_secret; then
    log "Config preflight OK: BACKUP_STATUS_SECRET is set."
    exit 0
  fi
  exit 1
fi

# Test seam: print the pg_dump args derived from BACKUP_EXCLUDE_TABLE_DATA
# (one per line) without touching the database. Used by db-backup.test.sh.
if [ "${1:-}" = "--print-dump-args" ]; then
  printf '%s\n' ${DUMP_ARGS[@]+"${DUMP_ARGS[@]}"}
  exit 0
fi

mkdir -p "$BACKUP_DIR"

# Preflight: a missing heartbeat secret can't stop the dump (data safety first),
# but it must not pass silently — alert now, and exit non-zero at the end so
# cron/log surface the misconfig instead of reporting a clean run.
SECRET_OK=1
check_status_secret || SECRET_OK=0

log "Starting backup: $FILENAME"
if [ ${#DUMP_ARGS[@]} -gt 0 ]; then
  log "Excluding table data (schema kept): $BACKUP_EXCLUDE_TABLE_DATA"
fi
if pg_dump ${DUMP_ARGS[@]+"${DUMP_ARGS[@]}"} 2>"$ERR_LOG" | gzip > "$BACKUP_DIR/$FILENAME"; then
  SIZE_BYTES=$(stat -c %s "$BACKUP_DIR/$FILENAME" 2>/dev/null || wc -c < "$BACKUP_DIR/$FILENAME")
  SIZE_HUMAN=$(du -h "$BACKUP_DIR/$FILENAME" | cut -f1)
  log "Backup complete: $FILENAME ($SIZE_HUMAN)"

  payload=$(printf '{"status":"success","filename":%s,"sizeBytes":%s}' \
    "$(printf '%s' "$FILENAME" | json_escape)" \
    "$SIZE_BYTES")
  if ! post_status "success" "$payload"; then
    log "Could not record success heartbeat (app unreachable). Backup file is intact on disk."
  fi
else
  rc=$?
  ERR_EXCERPT=$(tail -c 4096 "$ERR_LOG" 2>/dev/null || echo "(no stderr captured)")
  log "Backup FAILED with exit code $rc"
  log "Last stderr: $ERR_EXCERPT"
  rm -f "$BACKUP_DIR/$FILENAME"
  notify_failure "$ERR_EXCERPT"
  exit "$rc"
fi

# Clean up old backups
DELETED=$(find "$BACKUP_DIR" -name "openpairing2_*.sql.gz" -type f -mtime +"$BACKUP_RETENTION_DAYS" -print -delete | wc -l)
if [ "$DELETED" -gt 0 ]; then
  log "Cleaned up $DELETED backup(s) older than $BACKUP_RETENTION_DAYS days."
fi

log "Done."

# Data is safe on disk, but a missing heartbeat secret left this run
# unmonitored — exit non-zero so the failure is loud rather than silent.
if [ "$SECRET_OK" -ne 1 ]; then
  log "Backup written, but heartbeat is UNMONITORED (BACKUP_STATUS_SECRET unset)."
  exit 1
fi
