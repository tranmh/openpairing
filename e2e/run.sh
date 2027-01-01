#!/usr/bin/env bash
set -euo pipefail

# ─── E2E Test Runner ─────────────────────────────────────────────────────────
# Usage: ./e2e/run.sh [--driver api|ui] [--profile offline] [--headed]
#                     [--start-server [--no-build] | --start-dev] [-- <playwright args>]
#        ./e2e/run.sh --driver binary [--target linux-x64|win-x64] [--no-build] [-- <playwright args>]
#        ./e2e/run.sh --driver sync [--no-build] [-- <playwright args>]
# Default driver: api
#
# PostgreSQL: works with either a local PostgreSQL or the Docker one — the check
# is connection-based against the host/port in DATABASE_URL, not Docker-specific.
#
# The server under test (BASE_URL, default http://localhost:$PORT, PORT 3000):
#   --start-server  a PRODUCTION build: `next build` into its own directory
#                   (NEXT_DIST_DIR, default .next-e2e — a developer's .next and
#                   the dev server's .next/dev stay untouched), then `next
#                   start`. Always builds (a few minutes): pages and feeds with
#                   `revalidate` bake data in at build time, so "sources
#                   unchanged" is no reliable reason to skip it. --no-build
#                   reuses the last build in NEXT_DIST_DIR (your call that it
#                   is current). Refuses when something already answers at
#                   BASE_URL: a gate run tests the server it built. The npm
#                   scripts (test:e2e*) pass it — the gate.
#   --start-dev     the development server (`next dev`); a server already
#                   answering at BASE_URL is used instead.
#   neither         a server answering at BASE_URL is used; otherwise the
#                   script starts a production server, as --start-server.
# START_SERVER=1 / START_DEV=1 are the same as the flags.
#
# --profile offline (docs/plans/offline-single-binary.md, Phase 1): the same
# specs against a server in the offline profile (PGlite on a fresh data
# directory — E2E_OFFLINE_DATA_DIR, default a new temp directory —, port
# E2E_OFFLINE_PORT (3100), the PGlite test socket on E2E_OFFLINE_SOCKET_PORT
# (55432) for the helpers' direct database access). It always starts its own
# server (never reuses a running one) and starts it BEFORE the database checks
# (the server creates the database and opens the socket):
#   default / --start-server  a production build of the OFFLINE build
#                   (OPENPAIRING_BUILD=offline) into its own directory
#                   (NEXT_DIST_DIR, default .next-e2e-offline — never shared
#                   with the default profile's .next-e2e, nor with
#                   scripts/build-offline.mjs' .next-offline), built with
#                   OPENPAIRING_TEST_AIDS_BUILD=1 (the only build whose
#                   production server accepts the test socket; the binary's
#                   never does), then `next start` with OPENPAIRING_PROFILE=
#                   offline. `next start`, not the standalone `server.js`:
#                   the test socket is a dev dependency, kept out of every
#                   standalone; the shipped standalone itself is what
#                   --driver binary and --driver sync run.
#   --start-dev     `next dev` in the offline profile.
# The specs of features the profile switches off are skipped by
# e2e/offline-profile.ts (listed with their reason before the run). The data
# directory is removed on every exit (E2E_OFFLINE_KEEP_DATA=1 keeps it).
#
# A server this script starts gets the run's environment: NEXTAUTH_URL /
# APP_URL = BASE_URL, PORT, ADMIN_NOTIFICATION_ENABLED=false, the DWZ / FIDE
# list syncs off (each only when not set already). A production server also
# gets test secrets — AUTH_SECRET = NEXTAUTH_SECRET and QR_SECRET, random per
# run, when not set in the environment (production refuses to sign export,
# erasure, unsubscribe and QR payloads without them; the e2e helpers read the
# same variables first; the offline profile takes AUTH_SECRET from the
# environment before its data directory's) — and AUTH_TRUST_HOST=true. Its
# log goes to a per-run file under $TMPDIR (worktree, port and mode in the
# name; path printed; E2E_SERVER_LOG — or the older E2E_DEV_LOG — names the
# file instead); the run ends with the server's peak resident memory and,
# when this script owns the server, the Playwright summary again. A dev
# server that hit Next's memory-threshold restart during the run (requests
# reset mid-run) fails the run, naming the cause.
#
# Teardown: the server, the build and Playwright run in their own process
# groups (e2e/process-group.sh); on every exit — pass, fail, Ctrl-C, SIGTERM —
# the script stops exactly those groups (SIGTERM, then SIGKILL after 10 s).
# Playwright's own `webServer` (e2e/playwright.config.ts) starts `npm run dev`
# only when Playwright is run directly and nothing answers at BASE_URL.
#
# --driver binary / --driver sync: their own runners (e2e/binary/run-binary.sh,
# e2e/sync/run-sync.sh), exec'd before anything below; they run the shipped
# standalone of scripts/build-offline.mjs.
#
# Examples:
#   ./e2e/run.sh                          # Run all tests with API driver
#   ./e2e/run.sh --driver ui              # Run all tests with UI driver
#   ./e2e/run.sh --driver ui --headed     # UI tests with visible browser
#   ./e2e/run.sh --start-server           # Build + start a production server first
#   ./e2e/run.sh --start-server --no-build -- tests/api/foo.spec.ts   # reuse the last build
#   ./e2e/run.sh --start-dev              # Start the dev server before testing
#   ./e2e/run.sh -- --grep "swiss"        # Pass args to playwright
#   ./e2e/run.sh -- tests/lifecycle/      # Run specific test folder
#   ./e2e/run.sh --profile offline        # Against a production build in the offline profile
#   ./e2e/run.sh --profile offline --start-dev      # ... against `next dev` in the offline profile
#   ./e2e/run.sh --driver binary          # The offline single-file binary (Linux, no network)
#   ./e2e/run.sh --driver binary --target win-x64   # ... in the Windows test VM
#   ./e2e/run.sh --driver sync            # The offline sync between two servers
# ─────────────────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

# ─── The offline binary and the sync (their own runners) ─────────────────────
# --driver binary [--target linux-x64|win-x64] [--no-build]: e2e/binary/run-binary.sh
# (docs/plans/offline-single-binary.md, Phase 2). Nothing below runs for it.
_driver="${E2E_DRIVER:-}"
_prev=""
for _arg in "$@"; do
  [[ "$_arg" == "--" ]] && break
  [[ "$_prev" == "--driver" ]] && _driver="$_arg"
  _prev="$_arg"
done
if [[ "$_driver" == "binary" ]]; then
  exec bash "$SCRIPT_DIR/binary/run-binary.sh" "$@"
fi
# --driver sync [--no-build]: e2e/sync/run-sync.sh — a hosted and an offline
# server of one production build, the sync specs between them (Phase 3b).
if [[ "$_driver" == "sync" ]]; then
  exec bash "$SCRIPT_DIR/sync/run-sync.sh" "$@"
fi

# ─── Parse arguments ─────────────────────────────────────────────────────────

DRIVER="${E2E_DRIVER:-api}"
HEADED=""
START_DEV="${START_DEV:-}"
START_SERVER="${START_SERVER:-}"
NO_BUILD=""
PROFILE=""
PLAYWRIGHT_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --driver)
      DRIVER="$2"
      shift 2
      ;;
    --headed)
      HEADED="1"
      shift
      ;;
    --profile)
      PROFILE="$2"
      shift 2
      ;;
    --start-dev)
      START_DEV="1"
      shift
      ;;
    --start-server)
      START_SERVER="1"
      shift
      ;;
    --no-build)
      NO_BUILD="1"
      shift
      ;;
    --)
      shift
      PLAYWRIGHT_ARGS=("$@")
      break
      ;;
    *)
      PLAYWRIGHT_ARGS+=("$1")
      shift
      ;;
  esac
done

export E2E_DRIVER="$DRIVER"

# The server of a test run never fetches the DWZ / FIDE lists from the
# internet: a finished DWZ import deletes every other DWZ list, the specs'
# fixture lists included, and a spec must not depend on a real list. Applies
# to the server this script starts and to the one Playwright starts on demand
# (both inherit this environment). Set either to "true" to override.
export DWZ_SYNC_ENABLED="${DWZ_SYNC_ENABLED:-false}"
export FIDE_SYNC_ENABLED="${FIDE_SYNC_ENABLED:-false}"
if [[ -n "$START_DEV" && -n "$START_SERVER" ]]; then
  echo "--start-dev and --start-server exclude each other" >&2
  exit 2
fi
if [[ -n "$NO_BUILD" && -n "$START_DEV" ]]; then
  echo "--no-build applies to --start-server (the production build) only" >&2
  exit 2
fi

# ─── Offline profile (opt-in) ────────────────────────────────────────────────
OFFLINE=""
if [[ -n "$PROFILE" ]]; then
  if [[ "$PROFILE" != "offline" ]]; then
    echo "Unknown --profile '$PROFILE' (only: offline)" >&2
    exit 2
  fi
  OFFLINE="1"
  OFFLINE_PORT="${E2E_OFFLINE_PORT:-3100}"
  OFFLINE_SOCKET_PORT="${E2E_OFFLINE_SOCKET_PORT:-55432}"
  if [[ -n "${E2E_OFFLINE_DATA_DIR:-}" ]]; then
    if [[ -e "$E2E_OFFLINE_DATA_DIR" && -n "$(ls -A "$E2E_OFFLINE_DATA_DIR" 2>/dev/null)" ]]; then
      echo "E2E_OFFLINE_DATA_DIR=$E2E_OFFLINE_DATA_DIR is not empty: the offline run needs a fresh data directory" >&2
      exit 2
    fi
    mkdir -p "$E2E_OFFLINE_DATA_DIR"
    OFFLINE_DATA_DIR="$E2E_OFFLINE_DATA_DIR"
  else
    OFFLINE_DATA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/openpairing2-e2e-offline.XXXXXX")"
  fi
  export E2E_PROFILE=offline
  export OPENPAIRING_PROFILE=offline
  export OPENPAIRING_DATA_DIR="$OFFLINE_DATA_DIR"
  export OPENPAIRING_PGLITE_SOCKET_PORT="$OFFLINE_SOCKET_PORT"
  export PORT="$OFFLINE_PORT"
  export BASE_URL="http://localhost:$OFFLINE_PORT"
  export NEXTAUTH_URL="$BASE_URL"
  export APP_URL="$BASE_URL"
  # The helpers' direct database access (db-admin) and the reachability check go to the test socket.
  export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$OFFLINE_SOCKET_PORT/postgres?sslmode=disable"
  export ADMIN_NOTIFICATION_ENABLED=false
  # Phase 3c: the offline server's daily hello never leaves this machine in a test run.
  export OPENPAIRING_HELLO=off
fi

# The port: PORT, else the one in BASE_URL, else 3000; BASE_URL follows PORT.
if [[ -z "${BASE_URL:-}" ]]; then
  export PORT="${PORT:-3000}"
  export BASE_URL="http://localhost:$PORT"
elif [[ -z "${PORT:-}" ]]; then
  _hostport="${BASE_URL#*://}"; _hostport="${_hostport%%/*}"
  if [[ "$_hostport" == *:* ]]; then export PORT="${_hostport##*:}"; else export PORT=80; fi
fi
export BASE_URL

if [[ -n "$HEADED" ]]; then
  export HEADED=1
fi

# ─── Colors ──────────────────────────────────────────────────────────────────

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
NC='\033[0m'

ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
fail() { echo -e "  ${RED}✗${NC} $1"; echo -e "    ${YELLOW}Fix:${NC} $2"; return 1; }
info() { echo -e "  ${YELLOW}ℹ${NC} $1"; }

# ─── Resolve DATABASE_URL → host/port ─────────────────────────────────────────
# Prefer the live env var, then .env.local, then .env. Works for both a local
# PostgreSQL and the Docker one (both resolve to whatever DATABASE_URL points at).

resolve_database_url() {
  if [[ -n "${DATABASE_URL:-}" ]]; then
    printf '%s' "$DATABASE_URL"
    return
  fi
  local f line
  for f in ".env.local" ".env"; do
    [[ -f "$f" ]] || continue
    line="$(grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$f" | tail -1)" || true
    if [[ -n "$line" ]]; then
      line="${line#*=}"
      line="${line#\"}"; line="${line%\"}"
      line="${line#\'}"; line="${line%\'}"
      printf '%s' "$line"
      return
    fi
  done
}

DB_URL="$(resolve_database_url)"
# Strip scheme + credentials (use last @ so passwords containing @ survive).
DB_HOSTPORT="${DB_URL##*@}"
DB_HOSTPORT="${DB_HOSTPORT%%[/?]*}"
DB_HOST="${DB_HOSTPORT%%:*}"
DB_PORT="${DB_HOSTPORT##*:}"
# No ":" in host:port means no explicit port → both expansions return the host.
[[ "$DB_PORT" == "$DB_HOSTPORT" || -z "$DB_PORT" ]] && DB_PORT="5432"
[[ -z "$DB_HOST" ]] && DB_HOST="localhost"

postgres_reachable() {
  if command -v pg_isready &>/dev/null; then
    pg_isready -h "$DB_HOST" -p "$DB_PORT" &>/dev/null
  else
    timeout 3 bash -c "exec 3<>/dev/tcp/$DB_HOST/$DB_PORT" &>/dev/null
  fi
}

# ─── Precondition checks ────────────────────────────────────────────────────

echo "Checking preconditions..."
ERRORS=0

# 1. Node.js
if command -v node &>/dev/null; then
  ok "Node.js $(node -v)"
else
  fail "Node.js not found" "Install Node.js: https://nodejs.org/" || ERRORS=$((ERRORS + 1))
fi

# 2. Dependencies installed
if [[ -d "node_modules" ]]; then
  ok "node_modules present"
else
  fail "Dependencies not installed" "npm install" || ERRORS=$((ERRORS + 1))
fi

# 3. Playwright installed
if [[ -d "node_modules/@playwright/test" ]]; then
  ok "Playwright installed"
else
  fail "Playwright not installed" "npm install -D @playwright/test" || ERRORS=$((ERRORS + 1))
fi

# 4. Playwright Chromium (required by BOTH drivers — even the api project
#    authenticates through a chromium login in global-setup, so it must exist).
#    Detect by verifying every chromium install-location reported by --dry-run
#    actually exists on disk (this also catches a missing chrome-headless-shell).
MISSING_BROWSER=""
while IFS= read -r loc; do
  [[ -z "$loc" ]] && continue
  if [[ ! -d "$loc" ]]; then MISSING_BROWSER="$loc"; break; fi
done < <(npx playwright install chromium --dry-run 2>/dev/null \
           | sed -n 's/.*Install location:[[:space:]]*//p' \
           | grep -i chromium)

if [[ -z "$MISSING_BROWSER" ]]; then
  ok "Chromium browser available"
else
  fail "Chromium not installed (required for both api and ui drivers)" \
    "npx playwright install chromium" || ERRORS=$((ERRORS + 1))
fi

# ─── The server under test, and its teardown (one mechanism, both profiles) ──
# shellcheck source=e2e/process-group.sh
source "$SCRIPT_DIR/process-group.sh"
DEV_PID=""        # process group of the server we started (dev or production)
BUILD_PID=""      # process group of a running `next build`
PW_PID=""         # process group of Playwright, when we own the server
RSS_PID=""        # the resident-memory sampler of our server
SERVER_MODE=""    # prod | dev — only when this script starts the server
SERVER_LOG=""
RSS_FILE=""
NEXT_ENV_BACKUP=""
PW_LOG=""         # Playwright's output, kept to repeat the summary last
PW_OUT=""
TEE_PID=""
WORKTREE_TAG="$(basename "$PROJECT_DIR")"
LOG_DIR="${TMPDIR:-/tmp}"
PROFILE_TAG="${OFFLINE:+-offline}"
MEMORY_RESTART_MARK="approaching the used memory threshold"

base_url_answers() { curl -s --max-time 2 "$BASE_URL" >/dev/null 2>&1; }
# Offline: the server is up when it answers AND its test socket accepts connections.
offline_server_ready() { curl -s --max-time 5 "$BASE_URL/api/health" >/dev/null 2>&1 && postgres_reachable; }

# `next build` into another directory rewrites next-env.d.ts (the types of ITS
# directory) and adds that directory's types to tsconfig.json's `include`: put
# both files back as they were (the dev server, `npm run typecheck` and git
# read them). NEXT_ENV_BACKUP is a directory holding the copies.
restore_next_env() {
  if [[ -n "$NEXT_ENV_BACKUP" && -d "$NEXT_ENV_BACKUP" ]]; then
    local f
    for f in next-env.d.ts tsconfig.json; do
      [[ -f "$NEXT_ENV_BACKUP/$f" ]] && cp "$NEXT_ENV_BACKUP/$f" "$f" 2>/dev/null || true
      rm -f -- "$NEXT_ENV_BACKUP/$f"
    done
    rmdir -- "$NEXT_ENV_BACKUP" 2>/dev/null || true
  fi
  NEXT_ENV_BACKUP=""
}

# The peak resident set of a process group (its session: setsid), in KB, into $2.
sample_rss() {
  local pgid="$1" out="$2" peak=0 cur
  while group_alive "$pgid"; do
    cur="$(ps -o rss= -g "$pgid" 2>/dev/null | awk '{ s += $1 } END { print s + 0 }')"
    if (( cur > peak )); then peak="$cur"; echo "$peak" >"$out"; fi
    sleep 5
  done
}

# start_server <prod|dev>: our server in its own process group (DEV_PID).
start_server() {
  local cmd=(npx next dev -p "$PORT")
  [[ "$1" == "prod" ]] && cmd=(npx next start -p "$PORT")
  # One log mechanism: a per-run file, unless the caller names one
  # (E2E_SERVER_LOG; E2E_DEV_LOG is its older name, finding 67).
  local named="${E2E_SERVER_LOG:-${E2E_DEV_LOG:-}}"
  if [[ -n "$named" ]]; then
    SERVER_LOG="$named"
    : >"$SERVER_LOG"
  else
    SERVER_LOG="$(mktemp "$LOG_DIR/openpairing2-e2e-$WORKTREE_TAG-$PORT$PROFILE_TAG-$1-server.XXXXXX.log")"
  fi
  if ! command -v setsid &>/dev/null; then
    fail "setsid not found — needed to stop the server's whole process tree" \
      "Install util-linux, or start the server yourself and run without --start-server / --start-dev" \
      || ERRORS=$((ERRORS + 1))
    return 0
  fi
  if ! start_in_group DEV_PID "${cmd[@]}" >"$SERVER_LOG" 2>&1 </dev/null; then
    fail "Could not start the server in its own process group" "See $SERVER_LOG" || ERRORS=$((ERRORS + 1))
    return 0
  fi
  local label="Dev server" ready=base_url_answers tries=60
  [[ "$1" == "prod" ]] && label="Production server"
  if [[ -n "$OFFLINE" ]]; then
    label="$label (offline profile)"
    ready=offline_server_ready
    tries=90
  fi
  for _ in $(seq 1 "$tries"); do
    "$ready" && break
    if ! group_alive "$DEV_PID"; then
      fail "$label exited during startup" "See $SERVER_LOG" || ERRORS=$((ERRORS + 1))
      return 0
    fi
    sleep 2
  done
  if "$ready"; then
    ok "$label started (process group $DEV_PID, log: $SERVER_LOG)"
    RSS_FILE="$(mktemp "$LOG_DIR/openpairing2-e2e-$WORKTREE_TAG-$PORT-rss.XXXXXX")"
    sample_rss "$DEV_PID" "$RSS_FILE" &
    RSS_PID=$!
  else
    fail "$label did not become ready within $((tries * 2))s" "See $SERVER_LOG" || ERRORS=$((ERRORS + 1))
  fi
}

# build_production: `next build` into NEXT_DIST_DIR, in its own process group.
# Offline: the offline build (OPENPAIRING_BUILD=offline, with the test aids),
# built without the profile's run-time variables — as scripts/build-offline.mjs
# builds it (no data directory, no socket; DATABASE_URL from .env as there).
build_production() {
  local build_log started status=0
  build_log="$(mktemp "$LOG_DIR/openpairing2-e2e-$WORKTREE_TAG-$PORT$PROFILE_TAG-build.XXXXXX.log")"
  NEXT_ENV_BACKUP="$(mktemp -d "$LOG_DIR/openpairing2-e2e-build-files.XXXXXX")"
  local f
  for f in next-env.d.ts tsconfig.json; do
    [[ -f "$f" ]] && cp "$f" "$NEXT_ENV_BACKUP/$f"
  done
  local build_cmd=(npx next build)
  if [[ -n "$OFFLINE" ]]; then
    build_cmd=(env -u OPENPAIRING_PROFILE -u OPENPAIRING_DATA_DIR -u OPENPAIRING_PGLITE_SOCKET_PORT -u DATABASE_URL
      OPENPAIRING_TEST_AIDS_BUILD=1 npx next build)
  fi
  info "Building the production server${OFFLINE:+ (offline build)} (next build → $NEXT_DIST_DIR; log: $build_log) ..."
  started=$(date +%s)
  if ! start_in_group BUILD_PID "${build_cmd[@]}" >"$build_log" 2>&1 </dev/null; then
    restore_next_env
    fail "Could not start the build in its own process group" "Install util-linux (setsid)" || ERRORS=$((ERRORS + 1))
    return 0
  fi
  wait_group "$BUILD_PID" || status=$?
  BUILD_PID=""
  restore_next_env
  if [[ $status -ne 0 ]]; then
    tail -30 "$build_log" >&2 || true
    fail "next build failed (exit $status)" "See $build_log" || ERRORS=$((ERRORS + 1))
    return 0
  fi
  ok "Built in $(( $(date +%s) - started ))s"
}

# prepare_and_start: the environment of a server we start, the build, the start.
prepare_and_start() {
  # Never overriding what the caller set (the offline profile set its own above).
  export NEXTAUTH_URL="${NEXTAUTH_URL:-$BASE_URL}"
  export APP_URL="${APP_URL:-$BASE_URL}"
  export ADMIN_NOTIFICATION_ENABLED="${ADMIN_NOTIFICATION_ENABLED:-false}"
  # Playwright's own webServer stays off: this script owns the server.
  export E2E_SERVER_STARTED=1
  if [[ "$SERVER_MODE" == "prod" ]]; then
    if [[ -n "$OFFLINE" ]]; then
      # The offline build: its own build directory, and `next start` reads
      # the same config (distDir, the offline packages) as the build.
      export OPENPAIRING_BUILD=offline
      export NEXT_DIST_DIR="${NEXT_DIST_DIR:-.next-e2e-offline}"
    else
      export NEXT_DIST_DIR="${NEXT_DIST_DIR:-.next-e2e}"
    fi
    # Test secrets, random per run, only when the caller set none: the
    # session JWT (AUTH_SECRET), the signed export / erasure / unsubscribe
    # payloads (NEXTAUTH_SECRET — production refuses a fallback constant) and
    # the QR slips. One value for both auth variables, as the portal drivers
    # sign with either.
    local secret="${AUTH_SECRET:-${NEXTAUTH_SECRET:-}}"
    if [[ -z "$secret" ]]; then
      secret="e2e-$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')"
    fi
    export AUTH_SECRET="${AUTH_SECRET:-$secret}"
    export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-$secret}"
    export QR_SECRET="${QR_SECRET:-e2e-qr-$(node -e 'process.stdout.write(require("crypto").randomBytes(16).toString("hex"))')}"
    export AUTH_TRUST_HOST="${AUTH_TRUST_HOST:-true}"
    if [[ -n "$NO_BUILD" ]]; then
      if [[ -f "$NEXT_DIST_DIR/BUILD_ID" ]]; then
        info "--no-build: reusing the build in $NEXT_DIST_DIR (built $(date -r "$NEXT_DIST_DIR/BUILD_ID" '+%F %T'))"
      else
        fail "--no-build: no build in $NEXT_DIST_DIR" "Run without --no-build" || ERRORS=$((ERRORS + 1))
      fi
    else
      build_production
    fi
  fi
  if [[ $ERRORS -eq 0 ]]; then
    if [[ -z "$OFFLINE" && -z "${OFFLINE_DOWNLOADS_DIR:-}" ]]; then
      # The hosted /download page and its counted redirect (Phase 3c) read the
      # manifest from here; the specs write and remove it. A fresh, empty
      # directory per run (no manifest = "not available yet"), removed on exit.
      E2E_DOWNLOADS_TMP="$(mktemp -d "${TMPDIR:-/tmp}/openpairing2-e2e-downloads.XXXXXX")"
      export OFFLINE_DOWNLOADS_DIR="$E2E_DOWNLOADS_TMP"
    fi
    info "Starting the $( [[ "$SERVER_MODE" == prod ]] && echo "production" || echo "dev") server${OFFLINE:+ in the offline profile (data: $OFFLINE_DATA_DIR)} at $BASE_URL ..."
    start_server "$SERVER_MODE"
  fi
}

teardown() {
  local status=$?
  trap - EXIT INT TERM
  stop_group "$BUILD_PID"
  restore_next_env
  if group_alive "$DEV_PID"; then
    info "Stopping the server we started (process group $DEV_PID) ..."
  fi
  stop_group "$DEV_PID"
  DEV_PID=""
  if [[ -n "$RSS_PID" ]]; then
    kill "$RSS_PID" 2>/dev/null || true
    wait "$RSS_PID" 2>/dev/null || true
  fi
  if [[ -n "${E2E_DOWNLOADS_TMP:-}" && -d "$E2E_DOWNLOADS_TMP" ]]; then
    rm -r -- "$E2E_DOWNLOADS_TMP" </dev/null 2>/dev/null || true
  fi
  if [[ -n "$OFFLINE" && -n "${OFFLINE_DATA_DIR:-}" && -d "$OFFLINE_DATA_DIR" ]]; then
    if [[ "${E2E_OFFLINE_KEEP_DATA:-}" == "1" ]]; then
      info "Data directory kept (E2E_OFFLINE_KEEP_DATA=1): $OFFLINE_DATA_DIR"
    else
      rm -r -- "$OFFLINE_DATA_DIR" </dev/null 2>/dev/null || true
      info "Data directory removed"
    fi
  fi
  if [[ -n "$SERVER_LOG" ]]; then
    if [[ -n "$RSS_FILE" && -s "$RSS_FILE" ]]; then
      info "Server peak resident memory: $(( $(cat "$RSS_FILE") / 1024 )) MB (mode $SERVER_MODE${OFFLINE:+, profile offline}, sampled every 5 s)"
    fi
    [[ -n "$RSS_FILE" ]] && rm -f -- "$RSS_FILE"
    if [[ "$SERVER_MODE" == "dev" ]] && grep -q "$MEMORY_RESTART_MARK" "$SERVER_LOG" 2>/dev/null; then
      echo -e "${RED}The dev server hit Next's memory-threshold restart during the run" \
        "(\"Server is approaching the used memory threshold, restarting...\"): requests in flight were reset," \
        "so failures of this run may be that restart, not the product. Run with --start-server (production build)" \
        "or fewer specs. Log: $SERVER_LOG${NC}" >&2
      [[ $status -eq 0 ]] && status=3
    fi
    info "Server log: $SERVER_LOG"
  fi
  if [[ -n "$PW_OUT" ]]; then
    # Close our end of the tee and let it write the last lines.
    exec {PW_OUT}>&-
    wait "$TEE_PID" 2>/dev/null || true
  fi
  if [[ -n "$PW_LOG" && -f "$PW_LOG" ]]; then
    echo ""
    echo "Summary (driver=$DRIVER${OFFLINE:+, profile=offline}, exit $status):"
    sed 's/\x1b\[[0-9;]*m//g' "$PW_LOG" | grep -E '^ +[0-9]+ (passed|failed|flaky|skipped|did not run|interrupted)' || echo "  (no Playwright summary: the run ended before it)"
    rm -f -- "$PW_LOG"
  fi
  exit "$status"
}

# Playwright gets the signal as its whole process group (npx → playwright →
# workers), as a terminal's Ctrl-C would deliver it; a running build too.
on_signal() {
  trap - INT TERM
  signal_group "$PW_PID" "$1"
  PW_PID=""
  signal_group "$BUILD_PID" "$1"
  BUILD_PID=""
  exit "$2"
}
trap teardown EXIT
trap 'on_signal INT 130' INT
trap 'on_signal TERM 143' TERM

# Offline profile: the server comes first — it creates the database (PGlite,
# migrations on first connect) and opens the test socket the checks below use.
# It is always ours: never a server that already answers.
if [[ -n "$OFFLINE" ]]; then
  if base_url_answers; then
    fail "Something already answers at $BASE_URL" "Stop it or set E2E_OFFLINE_PORT" || ERRORS=$((ERRORS + 1))
  else
    SERVER_MODE="prod"
    [[ -n "$START_DEV" ]] && SERVER_MODE="dev"
    prepare_and_start
  fi
fi

# 5. PostgreSQL running (local or Docker — checked by connection)
if [[ -n "$OFFLINE" ]]; then
  : # checked with the server start above (the PGlite test socket)
elif postgres_reachable; then
  ok "PostgreSQL reachable at $DB_HOST:$DB_PORT"
else
  fail "PostgreSQL not reachable at $DB_HOST:$DB_PORT" \
    "Start a local PostgreSQL on $DB_PORT, or run: docker compose up -d" \
    || ERRORS=$((ERRORS + 1))
fi

# 6. Database migrated
if [[ -n "$OFFLINE" ]]; then
  info "Offline profile: the server migrated its fresh database on start"
elif [[ "${CI:-}" == "true" ]]; then
  info "CI detected — running prisma migrate deploy"
  npx prisma migrate deploy 2>/dev/null && ok "Database migrated" || {
    fail "Database migration failed" "Check DATABASE_URL and PostgreSQL connection" || ERRORS=$((ERRORS + 1))
  }
else
  if npx prisma migrate status 2>/dev/null | grep -q "Database schema is up to date"; then
    ok "Database schema up to date"
  else
    fail "Database not migrated" "npx prisma migrate dev" || ERRORS=$((ERRORS + 1))
  fi
fi

# 7. bbpPairings binary
if [[ -f "./bin/bbpPairings" ]]; then
  ok "bbpPairings binary found"
else
  fail "bbpPairings binary missing" "npm run install-bbp" || ERRORS=$((ERRORS + 1))
fi

# 8. Java JDK (JaVaFo needs `java` to run AND `javac` — the JaVaFoDaemon wrapper
#    is compiled from source on first use, so a JRE alone is not enough).
if command -v java &>/dev/null && command -v javac &>/dev/null; then
  ok "Java JDK ($(java -version 2>&1 | head -1 | sed -E 's/.*version "([^"]+)".*/\1/'), javac present)"
elif command -v java &>/dev/null; then
  fail "javac not found — JaVaFo compiles its daemon on first use, a JRE is not enough" \
    "Install a full JDK 17+ (e.g. 'sudo apt install openjdk-21-jdk')" \
    || ERRORS=$((ERRORS + 1))
else
  fail "Java not found (required by the JaVaFo pairing engine)" \
    "Install a JDK 17+ (e.g. 'sudo apt install openjdk-21-jdk') and ensure java/javac are on PATH" \
    || ERRORS=$((ERRORS + 1))
fi

# 9. JaVaFo jar (downloaded, not compiled — pairing engine for Swiss/Dutch)
if [[ -f "./bin/javafo.jar" ]]; then
  ok "JaVaFo jar found"
else
  fail "JaVaFo jar missing" "npm run install-javafo" || ERRORS=$((ERRORS + 1))
fi

# 10. The server of the default profile — decided after the checks above.
if [[ -n "$OFFLINE" ]]; then
  : # started before the database checks
elif [[ -n "$START_SERVER" ]]; then
  if base_url_answers; then
    fail "Something already answers at $BASE_URL — --start-server tests the server it builds" \
      "Stop it, choose another PORT / BASE_URL, or run without --start-server to test that server" \
      || ERRORS=$((ERRORS + 1))
  else
    SERVER_MODE="prod"
  fi
elif base_url_answers; then
  ok "Server running at $BASE_URL (not started by this script; used as it is)"
elif [[ -n "$START_DEV" ]]; then
  SERVER_MODE="dev"
else
  info "Nothing answers at $BASE_URL — starting a production server (as --start-server)"
  SERVER_MODE="prod"
fi

if [[ -z "$OFFLINE" && -n "$SERVER_MODE" && $ERRORS -eq 0 ]]; then
  prepare_and_start
fi

echo ""

if [[ $ERRORS -gt 0 ]]; then
  echo -e "${RED}$ERRORS precondition(s) failed. Fix the issues above and try again.${NC}"
  exit 1
fi

echo -e "${GREEN}All preconditions met.${NC}"
echo ""

# ─── Build Playwright command ────────────────────────────────────────────────

PW_CMD=(npx playwright test --config e2e/playwright.config.ts)

if [[ "$DRIVER" == "ui" && -n "$HEADED" ]]; then
  PW_CMD+=(--headed)
fi

if [[ "${CI:-}" == "true" ]]; then
  PW_CMD+=(--reporter=github,html)
fi

if [[ ${#PLAYWRIGHT_ARGS[@]} -gt 0 ]]; then
  PW_CMD+=("${PLAYWRIGHT_ARGS[@]}")
fi

# ─── Run tests ───────────────────────────────────────────────────────────────

if [[ -n "$OFFLINE" ]]; then
  echo "Skipped in the offline profile (e2e/offline-profile.ts):"
  npx tsx -e '
    import("./e2e/offline-profile.ts").then((m) => {
      for (const s of (m.OFFLINE_PROFILE_SKIPS ?? m.default.OFFLINE_PROFILE_SKIPS))
        console.log(`  - ${s.spec}${s.titles ? ` (${s.titles.map((t) => `"${t}"`).join(", ")})` : ""} [${s.tag}] ${s.reason}`);
    });'
  echo ""
fi

echo "Running E2E tests (driver=$DRIVER${OFFLINE:+, profile=offline}${SERVER_MODE:+, server=$SERVER_MODE})..."
echo "> ${PW_CMD[*]}"
echo ""

if [[ -n "$DEV_PID" ]]; then
  # We own a server — keep this shell alive so the traps can tear it down:
  # Playwright in its own group, in the background (e2e/process-group.sh).
  # Its output is also kept, so the teardown can repeat the summary last
  # (after the server's peak memory and log path).
  PW_LOG="$(mktemp "$LOG_DIR/openpairing2-e2e-$WORKTREE_TAG-$PORT$PROFILE_TAG-pw.XXXXXX")"
  exec {PW_OUT}> >(tee "$PW_LOG")
  TEE_PID=$!
  FORCE_COLOR=1 start_in_group PW_PID "${PW_CMD[@]}" >&"$PW_OUT" 2>&1
  [[ -n "$PW_PID" ]] || { echo "Could not start Playwright in its own process group" >&2; exit 1; }
  PW_STATUS=0
  wait_group "$PW_PID" || PW_STATUS=$?
  PW_PID=""
  exit "$PW_STATUS"
else
  trap - EXIT INT TERM
  exec "${PW_CMD[@]}"
fi
