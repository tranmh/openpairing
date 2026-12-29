#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# FIDE Elo rating-list local fetch → authenticated push to prod
#
# ratings.fide.com blocks the production server's IP (since 2026-07), so this
# script runs on a LOCAL, un-blocked machine: it downloads the 3 FIDE rating
# list zips (standard/rapid/blitz) directly from FIDE, verifies their
# integrity, then pushes each one to prod's token-authed internal endpoint,
# which imports it via a background job (the full existing sync pipeline —
# sync lock, disk-streamed parsing, history/percentile/milestone captures,
# rankings refresh). See docs/plans/fide-elo-import.md for the endpoint
# contract and operating notes.
#
# Usage:
#   scripts/elo_fetch.sh [options]
#
# Options:
#   --types LIST      Comma-separated subset of standard,rapid,blitz.
#                      Default: standard,rapid,blitz (in that order).
#   --force           Pass force=1 to the import endpoint (re-import even if
#                      the validity period was already imported).
#   --dry-run         Download + verify only; never uploads. Does not
#                      require FIDE_IMPORT_SECRET.
#   --keep-files      Do not delete downloaded zips on exit; print their paths.
#   --tunnel          Open an SSH -L tunnel to REMOTE_HOST (127.0.0.1:<port>
#                      -> 127.0.0.1:80 on the remote) and send requests
#                      through it with "Host: openpairing.org", instead of
#                      talking to OPENPAIRING_URL directly. Avoids the shared
#                      secret transiting the Cloudflare->origin cleartext hop.
#   --url URL          Override the base URL (default: $OPENPAIRING_URL).
#   --proxy URL        Route ONLY the FIDE downloads through this proxy
#                      (http://, https://, socks4://, socks4a://, socks5://,
#                      socks5h://). For when ratings.fide.com also blocks the
#                      local IP, e.g. via Tor: --proxy socks5h://127.0.0.1:9050.
#                      Uploads to OPENPAIRING_URL / the tunnel never use it.
#   --check-config     Verify FIDE_IMPORT_SECRET is set and that curl/unzip
#                      are present, report, and exit 0/1 without downloading.
#   --help             Show this usage and exit 0.
#
# Environment variables:
#   FIDE_IMPORT_SECRET       Bearer token for /api/internal/fide-import.
#                            Required unless --dry-run or --check-config.
#   OPENPAIRING_URL          Base URL of the target server.
#                            Default: https://openpairing.org
#   OPENPAIRING_HOST_HEADER  Host header to send (used with --tunnel).
#                            Default: openpairing.org
#   ELO_FETCH_DIR            Override the download working directory.
#                            Default: a fresh mktemp -d directory.
#   IMPORT_TIMEOUT_SECONDS   Max seconds to poll a single import job.
#                            Default: 1800
#   POLL_INTERVAL_SECONDS    Seconds between job-status polls.
#                            Default: 10
#   REMOTE_HOST              SSH target for --tunnel.
#                            Default: root@openpairing01
#   TEST_MODE                When "1", skip all network/ssh calls so the test
#                            harness can exercise flag parsing/config checks.
# ──────────────────────────────────────────────────────────

set -uo pipefail

# ─── Defaults ──
OPENPAIRING_URL="${OPENPAIRING_URL:-https://openpairing.org}"
OPENPAIRING_HOST_HEADER="${OPENPAIRING_HOST_HEADER:-openpairing.org}"
IMPORT_TIMEOUT_SECONDS="${IMPORT_TIMEOUT_SECONDS:-1800}"
POLL_INTERVAL_SECONDS="${POLL_INTERVAL_SECONDS:-10}"
REMOTE_HOST="${REMOTE_HOST:-root@openpairing01}"
TEST_MODE="${TEST_MODE:-0}"

TYPES_RAW="standard,rapid,blitz"
FORCE=0
DRY_RUN=0
KEEP_FILES=0
USE_TUNNEL=0
URL_OVERRIDE=""
PROXY=""
CHECK_CONFIG=0

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >&2; }

usage() {
  cat >&2 <<EOF
Usage: $0 [--types standard,rapid,blitz] [--force] [--dry-run]
          [--keep-files] [--tunnel] [--url URL] [--proxy URL]
          [--check-config] [--help]

  --types LIST     Comma-separated subset of standard,rapid,blitz.
                   Default: standard,rapid,blitz (in that order).
  --force          Re-import even if the validity period already exists.
  --dry-run        Download + verify only; no upload. No secret required.
  --keep-files     Keep downloaded zips on exit; print their paths.
  --tunnel         Push through an SSH tunnel to \$REMOTE_HOST instead of
                   talking to the base URL directly.
  --url URL        Override the base URL (default: \$OPENPAIRING_URL).
  --proxy URL      Route only the FIDE downloads through this proxy, e.g.
                   socks5h://127.0.0.1:9050 (Tor). Uploads never use it.
  --check-config   Verify FIDE_IMPORT_SECRET/curl/unzip and exit 0/1.
  --help           Show this usage and exit 0.
EOF
}

# ─── Workdir + cleanup ──
WORKDIR=""
TUNNEL_CTL=""
TUNNEL_PORT=""

cleanup() {
  if [ -n "$TUNNEL_CTL" ]; then
    if [ "$TEST_MODE" = "1" ]; then
      log "TEST_MODE: skipping ssh tunnel teardown for $TUNNEL_CTL"
    else
      ssh -S "$TUNNEL_CTL" -O exit "$REMOTE_HOST" >/dev/null 2>&1 || true
    fi
  fi
  if [ -n "$WORKDIR" ] && [ -d "$WORKDIR" ]; then
    if [ "$KEEP_FILES" = "1" ]; then
      log "Keeping downloaded files in: $WORKDIR"
    else
      rm -rf "$WORKDIR"
    fi
  fi
}
trap cleanup EXIT

# ─── Flag parsing ──
while [ $# -gt 0 ]; do
  case "$1" in
    --types)
      [ $# -ge 2 ] || { log "--types requires an argument"; usage; exit 2; }
      TYPES_RAW="$2"; shift 2 ;;
    --force)
      FORCE=1; shift ;;
    --dry-run)
      DRY_RUN=1; shift ;;
    --keep-files)
      KEEP_FILES=1; shift ;;
    --tunnel)
      USE_TUNNEL=1; shift ;;
    --url)
      [ $# -ge 2 ] || { log "--url requires an argument"; usage; exit 2; }
      URL_OVERRIDE="$2"; shift 2 ;;
    --proxy)
      [ $# -ge 2 ] || { log "--proxy requires an argument"; usage; exit 2; }
      PROXY="$2"; shift 2 ;;
    --check-config)
      CHECK_CONFIG=1; shift ;;
    --help|-h)
      usage; exit 0 ;;
    *)
      log "Unknown flag: $1"
      usage
      exit 2 ;;
  esac
done

# ─── Validate --types ──
VALID_TYPES="standard rapid blitz"
TYPES=()
OLD_IFS="$IFS"
IFS=','
for t in $TYPES_RAW; do
  IFS="$OLD_IFS"
  t_trimmed="$(printf '%s' "$t" | tr -d '[:space:]')"
  case " $VALID_TYPES " in
    *" $t_trimmed "*) ;;
    *)
      log "Invalid --types entry: '$t_trimmed' (must be one of: standard, rapid, blitz)"
      usage
      exit 2 ;;
  esac
  TYPES+=("$t_trimmed")
  IFS=','
done
IFS="$OLD_IFS"

if [ ${#TYPES[@]} -eq 0 ]; then
  log "No types selected"
  usage
  exit 2
fi

# ─── Validate --proxy ──
if [ -n "$PROXY" ]; then
  case "$PROXY" in
    http://?*|https://?*|socks4://?*|socks4a://?*|socks5://?*|socks5h://?*) ;;
    *)
      log "Invalid --proxy '$PROXY' (must start with http://, https://, socks4://, socks4a://, socks5:// or socks5h://)"
      usage
      exit 2 ;;
  esac
fi
# Proxy URL safe for logs: strip any user:pass@ credentials.
PROXY_DISPLAY="$(printf '%s' "$PROXY" | sed -E 's#^([a-z0-9]+://)[^@/]*@#\1***@#')"

# ─── Base URL resolution ──
BASE_URL="$OPENPAIRING_URL"
if [ -n "$URL_OVERRIDE" ]; then
  BASE_URL="$URL_OVERRIDE"
fi

# ─── --check-config ──
check_config() {
  local ok=1
  if [ -n "${FIDE_IMPORT_SECRET:-}" ]; then
    log "FIDE_IMPORT_SECRET is set."
  else
    log "ERROR: FIDE_IMPORT_SECRET is not set."
    ok=0
  fi
  if command -v curl >/dev/null 2>&1; then
    log "curl found: $(command -v curl)"
  else
    log "ERROR: curl not found on PATH."
    ok=0
  fi
  if command -v unzip >/dev/null 2>&1; then
    log "unzip found: $(command -v unzip)"
  else
    log "ERROR: unzip not found on PATH."
    ok=0
  fi
  [ "$ok" = "1" ]
}

if [ "$CHECK_CONFIG" = "1" ]; then
  if check_config; then
    log "Config preflight OK."
    exit 0
  fi
  log "Config preflight FAILED."
  exit 1
fi

# ─── Secret requirement ──
if [ "$DRY_RUN" != "1" ] && [ -z "${FIDE_IMPORT_SECRET:-}" ]; then
  log "ERROR: FIDE_IMPORT_SECRET is required (unless --dry-run). Use --check-config to verify."
  exit 1
fi

# TEST_MODE stops here — everything below this line touches the network or ssh.
if [ "$TEST_MODE" = "1" ]; then
  log "TEST_MODE=1: skipping network/ssh work. Types: ${TYPES[*]} force=$FORCE dry_run=$DRY_RUN url=$BASE_URL proxy=${PROXY_DISPLAY:-none}"
  exit 0
fi

# ─── Workdir ──
if [ -n "${ELO_FETCH_DIR:-}" ]; then
  WORKDIR="$ELO_FETCH_DIR"
  mkdir -p "$WORKDIR"
else
  WORKDIR="$(mktemp -d)"
fi
log "Working directory: $WORKDIR"

# ─── Tunnel setup ──
if [ "$USE_TUNNEL" = "1" ]; then
  TUNNEL_PORT=$(( (RANDOM % 20000) + 20000 ))
  TUNNEL_CTL="$WORKDIR/tunnel.ctl"
  log "Opening SSH tunnel to $REMOTE_HOST: 127.0.0.1:${TUNNEL_PORT} -> 127.0.0.1:80"
  if ! ssh -M -S "$TUNNEL_CTL" -fN -L "127.0.0.1:${TUNNEL_PORT}:127.0.0.1:80" "$REMOTE_HOST"; then
    log "ERROR: failed to open SSH tunnel to $REMOTE_HOST"
    exit 1
  fi
  BASE_URL="http://127.0.0.1:${TUNNEL_PORT}"
fi

# curl helper: adds the Host header when tunneling.
curl_json() {
  if [ "$USE_TUNNEL" = "1" ]; then
    curl "$@" -H "Host: ${OPENPAIRING_HOST_HEADER}"
  else
    curl "$@"
  fi
}

FAILURES=0
declare -a SUMMARY_LINES=()

fail() {
  local msg="$1"
  log "FAIL: $msg"
  FAILURES=$((FAILURES + 1))
}

# Extract a top-level string/number field from a small JSON blob.
# Prefers python3 (robust to escaping); falls back to sed for the common case.
json_field() {
  local json="$1" field="$2"
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$json" | python3 -c "
import json, sys
try:
    data = json.load(sys.stdin)
    v = data.get('$field', '')
    print(v if isinstance(v, str) else json.dumps(v))
except Exception:
    pass
" 2>/dev/null
  else
    printf '%s' "$json" \
      | sed -n "s/.*\"$field\"[[:space:]]*:[[:space:]]*\"\\([^\"]*\\)\".*/\\1/p" \
      | head -n1
  fi
}

process_type() {
  local t="$1"
  local upper_t
  upper_t="$(printf '%s' "$t" | tr '[:lower:]' '[:upper:]')"
  local type_param="FIDE_${upper_t}"
  local start_ts
  start_ts=$(date +%s)

  local zip="$WORKDIR/${t}_rating_list_xml.zip"
  local url="https://ratings.fide.com/download/${t}_rating_list_xml.zip"

  # Only the FIDE download honours --proxy; uploads go direct / via tunnel.
  local proxy_args=()
  if [ -n "$PROXY" ]; then
    proxy_args=(--proxy "$PROXY")
    log "[$type_param] Downloading $url via proxy $PROXY_DISPLAY"
  else
    log "[$type_param] Downloading $url"
  fi
  if ! curl -fL --retry 3 --retry-delay 5 -m 900 \
      "${proxy_args[@]}" \
      -A "OpenPairing2-EloFetch/1.0 (+https://openpairing.org)" \
      -o "$zip" "$url"; then
    fail "$type_param: download failed"
    return
  fi

  # ─── Integrity checks ──
  local size
  size=$(stat -c %s "$zip" 2>/dev/null || wc -c < "$zip")

  local magic
  magic=$(head -c 2 "$zip" 2>/dev/null | od -An -tx1 | tr -d ' \n')
  if [ "$magic" != "504b" ]; then
    fail "$type_param: file does not start with PK magic bytes (got: $magic)"
    return
  fi

  if [ "$size" -le 1000000 ]; then
    fail "$type_param: downloaded file too small ($size bytes, expected > 1000000)"
    return
  fi

  if [ "$size" -gt 52428800 ]; then
    fail "$type_param: downloaded file too large ($size bytes, server cap is 52428800)"
    return
  fi

  if ! unzip -t -qq "$zip" >/dev/null 2>&1; then
    fail "$type_param: unzip integrity test failed"
    return
  fi

  log "[$type_param] Integrity OK ($size bytes)"

  if [ "$DRY_RUN" = "1" ]; then
    SUMMARY_LINES+=("$type_param: bytes=$size dry-run (no upload)")
    log "[$type_param] --dry-run: skipping upload."
    return
  fi

  # ─── Upload ──
  local query="?type=${type_param}"
  if [ "$FORCE" = "1" ]; then
    query="${query}&force=1"
  fi

  log "[$type_param] Uploading to ${BASE_URL}/api/internal/fide-import${query}"
  local post_response post_http_code
  local post_body_file
  post_body_file="$WORKDIR/${t}_post_response.json"
  post_http_code=$(curl_json -fsS -m 1800 -o "$post_body_file" -w '%{http_code}' \
    -X POST \
    -H "Authorization: Bearer ${FIDE_IMPORT_SECRET}" \
    -H "Content-Type: application/zip" \
    --data-binary "@${zip}" \
    "${BASE_URL}/api/internal/fide-import${query}")
  local post_rc=$?
  post_response=$(cat "$post_body_file" 2>/dev/null || echo "")

  if [ "$post_rc" -ne 0 ]; then
    fail "$type_param: upload request failed (curl exit $post_rc): $post_response"
    return
  fi
  case "$post_http_code" in
    2*) ;;
    *)
      fail "$type_param: upload returned HTTP $post_http_code: $post_response"
      return
      ;;
  esac

  local job_id
  job_id=$(json_field "$post_response" "id")
  if [ -z "$job_id" ]; then
    fail "$type_param: no job id in response: $post_response"
    return
  fi

  # The server echoes how many bytes it actually received. If an intermediary
  # truncated the body (Next's proxy did exactly that at 10 MB before the
  # 2026-08-04 fix), the import is doomed — abort before wasting a poll cycle.
  local received_bytes
  received_bytes=$(json_field "$post_response" "bytes")
  if [ -n "$received_bytes" ] && [ "$received_bytes" != "$size" ]; then
    fail "$type_param: server received $received_bytes of $size uploaded bytes — body was truncated in transit (job $job_id will fail; check proxy/CDN body-size limits)"
    return
  fi

  log "[$type_param] Import job started: $job_id"

  # ─── Poll for completion ──
  local deadline=$(( $(date +%s) + IMPORT_TIMEOUT_SECONDS ))
  local poll_count=0
  local final_status=""
  while [ "$(date +%s)" -lt "$deadline" ]; do
    local get_body_file
    get_body_file="$WORKDIR/${t}_get_response.json"
    local get_http_code
    get_http_code=$(curl_json -fsS -m 60 -o "$get_body_file" -w '%{http_code}' \
      -H "Authorization: Bearer ${FIDE_IMPORT_SECRET}" \
      "${BASE_URL}/api/internal/fide-import?id=${job_id}")
    local get_rc=$?
    local get_response
    get_response=$(cat "$get_body_file" 2>/dev/null || echo "")

    if [ "$get_rc" -ne 0 ] || [ "$get_http_code" != "200" ]; then
      log "[$type_param] Poll request failed (HTTP ${get_http_code:-?}, curl exit $get_rc); will retry."
    else
      local status
      status=$(json_field "$get_response" "status")
      case "$status" in
        SUCCESS)
          final_status="SUCCESS"
          log "[$type_param] Job SUCCESS. metadata: $(json_field "$get_response" "metadata")"
          local output
          output=$(json_field "$get_response" "output")
          if [ -n "$output" ]; then
            log "[$type_param] Last output lines:"
            printf '%s\n' "$output" | tail -n 20 >&2
          fi
          break
          ;;
        FAILED)
          final_status="FAILED"
          log "[$type_param] Job FAILED. error: $(json_field "$get_response" "error")"
          local output
          output=$(json_field "$get_response" "output")
          if [ -n "$output" ]; then
            log "[$type_param] Last output lines:"
            printf '%s\n' "$output" | tail -n 40 >&2
          fi
          break
          ;;
        RUNNING|"")
          poll_count=$((poll_count + 1))
          if [ $((poll_count % 6)) -eq 0 ]; then
            log "[$type_param] Still running (job $job_id, ${poll_count} polls so far)..."
          fi
          ;;
        *)
          log "[$type_param] Unexpected status '$status'; continuing to poll."
          ;;
      esac
    fi
    sleep "$POLL_INTERVAL_SECONDS"
  done

  local elapsed=$(( $(date +%s) - start_ts ))

  if [ "$final_status" = "SUCCESS" ]; then
    SUMMARY_LINES+=("$type_param: bytes=$size job=$job_id status=SUCCESS elapsed=${elapsed}s")
  elif [ "$final_status" = "FAILED" ]; then
    fail "$type_param: import job failed (job $job_id)"
    SUMMARY_LINES+=("$type_param: bytes=$size job=$job_id status=FAILED elapsed=${elapsed}s")
  else
    fail "$type_param: job $job_id did not finish within ${IMPORT_TIMEOUT_SECONDS}s; it may still be running server-side — re-running is safe, the import resumes."
    SUMMARY_LINES+=("$type_param: bytes=$size job=$job_id status=TIMEOUT elapsed=${elapsed}s")
  fi
}

for t in "${TYPES[@]}"; do
  process_type "$t"
done

log "─── Summary ───"
for line in "${SUMMARY_LINES[@]}"; do
  log "$line"
done

if [ "$KEEP_FILES" = "1" ]; then
  log "Downloaded files kept in: $WORKDIR"
fi

if [ "$FAILURES" -gt 0 ]; then
  log "Done with $FAILURES failure(s)."
  exit 1
fi

log "Done. All types succeeded."
exit 0
