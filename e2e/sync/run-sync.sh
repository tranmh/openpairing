#!/usr/bin/env bash
# ─── e2e: the offline sync between two servers on this PC ───────────────────
# ./e2e/run.sh --driver sync [--no-build] [-- <playwright args>]
# (docs/plans/offline-single-binary.md, Phase 3b, E)
#
# 1. The production build of the offline binary (node_modules/.cache/
#    openpairing-offline/standalone, written by scripts/build-offline.mjs; it
#    never touches .next) — built when dist-offline/ is missing or older than
#    a source file, like --driver binary.
# 2. A throwaway PostgreSQL in Docker (container $E2E_SYNC_PG_CONTAINER,
#    port $E2E_SYNC_PG_PORT), migrated.
# 3. Two `node server.js` of that ONE build:
#    - the HOSTED server (port $E2E_SYNC_HOSTED_PORT): DATABASE_URL = the
#      throwaway database, OFFLINE_SYNC_ENABLED=true;
#    - the OFFLINE server (port $E2E_SYNC_OFFLINE_PORT): OPENPAIRING_PROFILE=
#      offline on a fresh data directory (PGlite).
#    Production builds, not two `next dev`: a dev server compiles every route
#    on first use and holds ~2-3 GB; a production server ~0.3-0.6 GB (the
#    run writes the measured RSS of both to measurements.json).
# 4. Playwright project "sync" (e2e/tests/sync/), serial.
# 5. Stops both servers and removes the container — only what it started.
#
# Output: ${TMPDIR:-/tmp}/openpairing2-e2e-sync/<time>/ (server logs,
# measurements.json, Playwright log).
# ─────────────────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_DIR"

BUILD="auto"
PLAYWRIGHT_ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --driver) shift 2 ;;
    --no-build) BUILD="no"; shift ;;
    --) shift; PLAYWRIGHT_ARGS=("$@"); break ;;
    *) PLAYWRIGHT_ARGS+=("$1"); shift ;;
  esac
done

PG_CONTAINER="${E2E_SYNC_PG_CONTAINER:-openpairing2-e2e-sync-pg}"
PG_PORT="${E2E_SYNC_PG_PORT:-55512}"
HOSTED_PORT="${E2E_SYNC_HOSTED_PORT:-3610}"
OFFLINE_PORT="${E2E_SYNC_OFFLINE_PORT:-3611}"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[0;33m'; NC='\033[0m'
ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
info() { echo -e "  ${YELLOW}ℹ${NC} $1"; }
die()  { echo -e "  ${RED}✗${NC} $1" >&2; exit 1; }

# shellcheck source=e2e/process-group.sh
source "$PROJECT_DIR/e2e/process-group.sh"

OUT_DIR="${TMPDIR:-/tmp}/openpairing2-e2e-sync/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT_DIR"
PW_LOG="$OUT_DIR/playwright.log"
OFFLINE_PID=""
PW_PID=""
OFFLINE_DATA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/openpairing2-e2e-sync-data.XXXXXX")"

cleanup() {
  local status=$?
  [[ -n "$PW_PID" ]] && signal_group "$PW_PID" TERM
  stop_group "$OFFLINE_PID"
  if declare -F sync_stop_hosted >/dev/null; then sync_stop_hosted; sync_stop_postgres; fi
  rm -rf "$OFFLINE_DATA_DIR"
  echo "Logs and measurements: $OUT_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "Offline sync e2e: hosted :$HOSTED_PORT ↔ offline :$OFFLINE_PORT"

# ─── 1. Build when stale ─────────────────────────────────────────────────────
MANIFEST="$PROJECT_DIR/dist-offline/manifest.json"
STANDALONE="$PROJECT_DIR/node_modules/.cache/openpairing-offline/standalone"
is_stale() {
  [[ -f "$MANIFEST" && -f "$STANDALONE/server.js" ]] || return 0
  local newest
  newest="$(git ls-files -co --exclude-standard -z \
    | grep -zvE '^(e2e/|docs/|dist-offline/)|(__tests__/|\.test\.[cm]?[jt]sx?$|\.md$)' \
    | xargs -0 stat -c '%Y' 2>/dev/null | sort -n | tail -1)"
  [[ -n "$newest" && "$newest" -gt "$(stat -c '%Y' "$MANIFEST")" ]]
}
if [[ "$BUILD" == "no" ]]; then
  [[ -f "$STANDALONE/server.js" ]] || die "no $STANDALONE/server.js: run without --no-build"
  info "--no-build: using the existing offline build"
elif is_stale; then
  info "the offline build is missing or older than the sources: building (node scripts/build-offline.mjs) ..."
  node scripts/build-offline.mjs >"$OUT_DIR/build.log" 2>&1 || { tail -30 "$OUT_DIR/build.log"; die "build failed (log: $OUT_DIR/build.log)"; }
  ok "built ($OUT_DIR/build.log)"
else
  ok "the offline build is up to date"
fi
[[ -f "$STANDALONE/server.js" ]] || die "no $STANDALONE/server.js after the build"

# ─── 2. Throwaway PostgreSQL, 3. the two servers (one build) ────────────────
# shellcheck source=e2e/sync/hosted-server.sh
source "$PROJECT_DIR/e2e/sync/hosted-server.sh"
VERSION="$(node -p 'require(process.argv[1]).version' "$MANIFEST" 2>/dev/null || echo e2e-sync)"
sync_start_postgres "$PG_CONTAINER" "$PG_PORT" "$OUT_DIR"
sync_start_hosted "$STANDALONE" "$HOSTED_PORT" "$OUT_DIR" "$VERSION"
sync_common_env "$PROJECT_DIR" "$VERSION"
start_in_group OFFLINE_PID env -i -C "$STANDALONE" "${SYNC_COMMON_ENV[@]}" PORT="$OFFLINE_PORT" \
  OPENPAIRING_PROFILE=offline OPENPAIRING_DATA_DIR="$OFFLINE_DATA_DIR" \
  OPENPAIRING_MIGRATIONS_DIR="$PROJECT_DIR/prisma/migrations" TMPDIR="$OFFLINE_DATA_DIR" \
  OPENPAIRING_SERVER_URL="http://127.0.0.1:$HOSTED_PORT" OPENPAIRING_TEST_RUN=1 \
  NEXTAUTH_URL="http://127.0.0.1:$OFFLINE_PORT" APP_URL="http://127.0.0.1:$OFFLINE_PORT" \
  node server.js >"$OUT_DIR/offline.log" 2>&1 || die "could not start the offline server"
sync_wait_up "http://127.0.0.1:$OFFLINE_PORT/api/health" "$OUT_DIR/offline.log"
ok "offline server :$OFFLINE_PORT (data: $OFFLINE_DATA_DIR)"
echo "{\"idle\": {\"hostedRssMb\": $(sync_rss_mb "$HOSTED_PID"), \"offlineRssMb\": $(sync_rss_mb "$OFFLINE_PID")}" >"$OUT_DIR/measurements.json"

# ─── 4. Playwright ──────────────────────────────────────────────────────────
export E2E_DRIVER=sync
export E2E_SYNC_HOSTED_URL="http://localhost:$HOSTED_PORT"
export E2E_SYNC_OFFLINE_URL="http://127.0.0.1:$OFFLINE_PORT"
export E2E_SYNC_OFFLINE_LOG="$OUT_DIR/offline.log"
export E2E_SYNC_OFFLINE_DATA_DIR="$OFFLINE_DATA_DIR"   # shadow.spec.ts: the owner's admin.yml
export E2E_SYNC_OUT="$OUT_DIR"
export DATABASE_URL="$SYNC_DB_URL"   # db-admin helpers: the HOSTED database
status=0
start_in_group PW_PID npx playwright test --config e2e/playwright.config.ts "${PLAYWRIGHT_ARGS[@]}" >"$PW_LOG" 2>&1 \
  || die "could not start Playwright"
tail -f --pid="$PW_PID" "$PW_LOG" &
wait_group "$PW_PID" || status=$?
PW_PID=""
echo ", \"afterRun\": {\"hostedRssMb\": $(sync_rss_mb "$HOSTED_PID"), \"offlineRssMb\": $(sync_rss_mb "$OFFLINE_PID")}}" >>"$OUT_DIR/measurements.json"
cat "$OUT_DIR/measurements.json"
exit "$status"
