# shellcheck shell=bash
# ─── A hosted openpairing server on this PC, for the sync specs ─────────────
# Sourced by e2e/sync/run-sync.sh (--driver sync) and e2e/binary/run-binary.sh
# (the binary's sync spec): a throwaway PostgreSQL in Docker and a hosted
# server (`node server.js` of the offline build's standalone — the same build
# serves the hosted profile when OPENPAIRING_PROFILE is unset) with
# OFFLINE_SYNC_ENABLED=true and the DSB / FIDE list crons OFF (they would
# download from the internet). Needs e2e/process-group.sh sourced first, and
# ok / info / die.
#
#   sync_start_postgres <container> <port> <log dir>   → SYNC_DB_URL
#   sync_start_hosted <standalone dir> <port> <log dir> <version> → HOSTED_PID
#   sync_stop_hosted; sync_stop_postgres <container>
#
# Stops only what it started.

SYNC_PG_STARTED=""
HOSTED_PID=""
SYNC_DB_URL=""

sync_start_postgres() {
  local container="$1" port="$2" out="$3"
  docker rm -f "$container" >/dev/null 2>&1 || true
  docker run -d --name "$container" -e POSTGRES_PASSWORD=postgres -p "127.0.0.1:$port:5432" postgres:16 >/dev/null \
    || die "could not start the PostgreSQL container $container on port $port"
  SYNC_PG_STARTED="$container"
  for _ in $(seq 1 60); do
    docker exec "$container" pg_isready -U postgres >/dev/null 2>&1 && break
    sleep 1
  done
  # pg_isready answers before the init script's restart: retry the first statement.
  for _ in $(seq 1 30); do
    docker exec "$container" psql -U postgres -c "create database sync_hosted" >/dev/null 2>&1 && break
    sleep 1
  done
  SYNC_DB_URL="postgresql://postgres:postgres@127.0.0.1:$port/sync_hosted"
  DATABASE_URL="$SYNC_DB_URL" npx prisma migrate deploy >"$out/migrate.log" 2>&1 || { tail -20 "$out/migrate.log"; die "migrate deploy failed"; }
  ok "PostgreSQL $container on :$port, migrated"
}

sync_stop_postgres() {
  [[ -n "$SYNC_PG_STARTED" ]] && docker rm -f "$SYNC_PG_STARTED" >/dev/null 2>&1 || true
  SYNC_PG_STARTED=""
}

# The environment both servers of the sync run share.
sync_common_env() {
  local project="$1" version="$2"
  SYNC_COMMON_ENV=(PATH="$PATH" HOME="$HOME" NODE_ENV=production HOSTNAME=127.0.0.1 NEXT_TELEMETRY_DISABLED=1
    OPENPAIRING_VERSION="$version" BBP_PAIRINGS_PATH="$project/bin/bbpPairings" JAVAFO_PATH="$project/bin/javafo.jar"
    ADMIN_NOTIFICATION_ENABLED=false)
}

sync_wait_up() { # <url> <log>
  for _ in $(seq 1 120); do
    curl -fsS -o /dev/null --max-time 2 "$1" 2>/dev/null && return 0
    sleep 1
  done
  tail -30 "$2"; die "no answer from $1 (log: $2)"
}

sync_start_hosted() {
  local standalone="$1" port="$2" out="$3" version="$4"
  local secret
  secret="$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')"
  sync_common_env "$PROJECT_DIR" "$version"
  start_in_group HOSTED_PID env -i -C "$standalone" "${SYNC_COMMON_ENV[@]}" PORT="$port" \
    DATABASE_URL="$SYNC_DB_URL" AUTH_SECRET="$secret" NEXTAUTH_SECRET="$secret" AUTH_TRUST_HOST=true \
    NEXTAUTH_URL="http://localhost:$port" APP_URL="http://localhost:$port" OFFLINE_SYNC_ENABLED=true \
    DWZ_SYNC_ENABLED=false FIDE_SYNC_ENABLED=false \
    node server.js >"$out/hosted.log" 2>&1 || die "could not start the hosted server"
  sync_wait_up "http://127.0.0.1:$port/api/health" "$out/hosted.log"
  ok "hosted server :$port"
}

sync_stop_hosted() {
  stop_group "$HOSTED_PID"
  HOSTED_PID=""
}

# The resident set of a process group, in MB.
sync_rss_mb() { ps -o rss= -g "$1" 2>/dev/null | awk '{ s += $1 } END { printf "%d", s / 1024 }'; }
