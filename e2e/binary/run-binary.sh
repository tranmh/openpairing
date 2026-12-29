#!/usr/bin/env bash
set -euo pipefail

# ─── E2E runner for the offline single-file binary ──────────────────────────
# Reached through ./e2e/run.sh --driver binary (docs/plans/offline-single-binary.md,
# Phase 2). Usage:
#   ./e2e/run.sh --driver binary [--target linux-x64|win-x64] [--no-build] [-- <playwright args>]
#
# 1. Builds dist-offline/ (scripts/build-offline.mjs, both targets) when it is
#    missing or older than a source file — or never with --no-build.
# 2. linux-x64 (default): the binary runs on this machine from an EMPTY home
#    (OPENPAIRING_HOME, a new temporary directory whose name has blanks and
#    umlauts), started by the specs; Playwright and the binary run inside
#    `bwrap --unshare-net`: a network namespace with loopback only, no route
#    out — unprivileged (Ubuntu's AppArmor userns restriction blocks
#    `unshare -rn` here; bwrap is allowed). Checked before the specs: only `lo`
#    in it, and a connection out fails.
# 3. win-x64: the Windows test VM — its scripts in scripts/offline/winvm/ (E2E_VM_DIR names
#    another scripts directory), its data in OPENPAIRING_WINVM_DIR (scripts/offline/winvm/
#    README.md; set up by scripts/bootstrap-deploy.sh). Checked first (vm-check.sh); then it
#    refuses when a VM is already up (never two; never stops one it did not
#    start); starts it, copies the exe in; marks a second copy as downloaded
#    (Mark of the Web) and opens it through Explorer once, to record what
#    SmartScreen does (screenshot kept; documented behaviour for an unsigned
#    file — never fails the run); then removes the guest's default routes
#    (no internet), runs the specs from here (the binary in the desktop
#    session, its loopback port through vm-forward.sh), reads Defender's and
#    the firewall's verdict, copies the logs out, and always stops the VM —
#    also on failure and Ctrl-C.
#
# Kept after the run: E2E_BINARY_KEEP=1 keeps the Linux home; logs, the
# measurements (measurements.json) and the screenshots go to
# ${TMPDIR:-/tmp}/openpairing2-e2e-binary/<target>-<time>/.
# ─────────────────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$PROJECT_DIR"

TARGET="linux-x64"
BUILD="auto"
PLAYWRIGHT_ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --driver) shift 2 ;;
    --target) TARGET="$2"; shift 2 ;;
    --no-build) BUILD="no"; shift ;;
    --) shift; PLAYWRIGHT_ARGS=("$@"); break ;;
    *) PLAYWRIGHT_ARGS+=("$1"); shift ;;
  esac
done
case "$TARGET" in
  linux-x64|win-x64) ;;
  *) echo "Unknown --target '$TARGET' (linux-x64 | win-x64)" >&2; exit 2 ;;
esac

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[0;33m'; NC='\033[0m'
ok()   { echo -e "  ${GREEN}✓${NC} $1"; }
info() { echo -e "  ${YELLOW}ℹ${NC} $1"; }
die()  { echo -e "  ${RED}✗${NC} $1" >&2; exit 1; }

# Playwright runs in its own process group, in the background, so a Ctrl-C /
# SIGTERM to this script reaches it at once instead of waiting for the whole
# run (e2e/process-group.sh). Its output goes to the screen and to $PW_LOG.
# shellcheck source=e2e/process-group.sh
source "$PROJECT_DIR/e2e/process-group.sh"
# shellcheck source=e2e/binary/leftovers.sh
source "$PROJECT_DIR/e2e/binary/leftovers.sh"
PW_PID=""
PW_OUT=""
TEE_PID=""
# run_playwright <cmd…>: returns Playwright's exit status.
run_playwright() {
  exec {PW_OUT}> >(tee "$PW_LOG")
  TEE_PID=$!
  FORCE_COLOR=1 start_in_group PW_PID "$@" >&"$PW_OUT" 2>&1 \
    || { echo "Could not start Playwright in its own process group" >&2; return 1; }
  local status=0
  wait_group "$PW_PID" || status=$?
  PW_PID=""
  flush_playwright_log
  return "$status"
}
flush_playwright_log() {
  [[ -n "$PW_OUT" ]] || return 0
  exec {PW_OUT}>&-
  PW_OUT=""
  wait "$TEE_PID" 2>/dev/null || true
}
# The INT / TERM trap of both targets: Playwright's group first, then exit
# into the target's EXIT cleanup.
on_signal() {
  trap - INT TERM
  signal_group "$PW_PID" "$1"
  PW_PID=""
  flush_playwright_log
  exit "$2"
}

DIST="$PROJECT_DIR/dist-offline"
MANIFEST="$DIST/manifest.json"
OUT_DIR="${TMPDIR:-/tmp}/openpairing2-e2e-binary/$TARGET-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$OUT_DIR"
export E2E_BINARY_REPORT="$OUT_DIR/measurements.json"
export E2E_DRIVER=binary
# Phase 3c: the binary's daily hello is off in every run (e2e/helpers/binary.ts helloEnv()); the
# hello spec points it at a server it starts itself. A test never contacts openpairing.org.
export OPENPAIRING_HELLO=off
export E2E_BINARY_TARGET="$TARGET"
export E2E_BINARY_MANIFEST="$MANIFEST"
export E2E_BINARY_OUT="$OUT_DIR"

echo "Offline binary e2e (target $TARGET)"

# ─── 1. Build when stale ─────────────────────────────────────────────────────
# Stale = no manifest, or a source file (tracked or new, not ignored; tests,
# e2e and docs aside) changed after it.
is_stale() {
  [[ -f "$MANIFEST" ]] || return 0
  local newest
  newest="$(git ls-files -co --exclude-standard -z \
    | grep -zvE '^(e2e/|docs/|dist-offline/)|(__tests__/|\.test\.[cm]?[jt]sx?$|\.md$)' \
    | xargs -0 stat -c '%Y' 2>/dev/null | sort -n | tail -1)"
  [[ -n "$newest" && "$newest" -gt "$(stat -c '%Y' "$MANIFEST")" ]]
}
if [[ "$BUILD" == "no" ]]; then
  [[ -f "$MANIFEST" ]] || die "no $MANIFEST: run without --no-build"
  info "--no-build: using the existing dist-offline/"
elif is_stale; then
  info "dist-offline/ is missing or older than the sources: building (node scripts/build-offline.mjs) ..."
  node scripts/build-offline.mjs >"$OUT_DIR/build.log" 2>&1 || { tail -30 "$OUT_DIR/build.log"; die "build failed (log: $OUT_DIR/build.log)"; }
  ok "built ($(grep -c '' "$OUT_DIR/build.log") log lines: $OUT_DIR/build.log)"
else
  ok "dist-offline/ is up to date"
fi
VERSION="$(node -p 'require(process.argv[1]).version' "$MANIFEST")"
if [[ "$TARGET" == "linux-x64" ]]; then BIN="$DIST/openpairing-$VERSION-linux-x64"; else BIN="$DIST/openpairing-$VERSION-win-x64.exe"; fi
[[ -f "$BIN" ]] || die "$BIN missing"
export E2E_BINARY="$BIN"
ok "binary $(basename "$BIN") ($(( $(stat -c %s "$BIN") / 1024 / 1024 )) MB), version $VERSION"
[[ -d node_modules/@playwright/test ]] || die "Playwright not installed (npm install)"

PW_CMD=(npx playwright test --config e2e/playwright.config.ts)
[[ ${#PLAYWRIGHT_ARGS[@]} -gt 0 ]] && PW_CMD+=("${PLAYWRIGHT_ARGS[@]}")

summary() {
  local status="$1" log="$2"
  echo ""
  if [[ -f "$E2E_BINARY_REPORT" ]]; then
    echo "Measurements ($E2E_BINARY_REPORT):"
    sed 's/^/  /' "$E2E_BINARY_REPORT"
    echo ""
  fi
  echo "Logs and screenshots: $OUT_DIR"
  echo "Summary (driver=binary, target=$TARGET, exit $status):"
  sed 's/\x1b\[[0-9;]*m//g' "$log" 2>/dev/null | grep -E '^ +[0-9]+ (passed|failed|flaky|skipped|did not run|interrupted)' || echo "  (no Playwright summary: the run ended before it)"
}

# ─── 2. Linux ────────────────────────────────────────────────────────────────
if [[ "$TARGET" == "linux-x64" ]]; then
  command -v bwrap >/dev/null || die "bwrap (bubblewrap) not found: it cuts the network without root (sudo apt install bubblewrap)"
  # An empty home whose path has blanks and non-ASCII letters (a Windows-like user name).
  BIN_HOME="$(mktemp -d "${TMPDIR:-/tmp}/openpairing e2e Jürgen Müller.XXXXXX")"
  export E2E_BINARY_HOME="$BIN_HOME"
  # A fake xdg-open first on PATH: records what the launcher opens (finding 30); the specs sign in with it.
  FAKE_BROWSER_DIR="$OUT_DIR/fake-browser"
  mkdir -p "$FAKE_BROWSER_DIR"
  export E2E_FAKE_BROWSER_DIR="$FAKE_BROWSER_DIR"
  export E2E_FAKE_BROWSER_LOG="$OUT_DIR/browser-opened.txt"
  printf '#!/bin/sh\nprintf "%%s\\n" "$1" >> %q\n' "$E2E_FAKE_BROWSER_LOG" > "$FAKE_BROWSER_DIR/xdg-open"
  chmod +x "$FAKE_BROWSER_DIR/xdg-open"
  PW_LOG="$OUT_DIR/playwright.log"
  # stop_home <home>: every data directory of the home that still holds a lock gets its own --stop —
  # this build's, then each older build's (update.spec.ts runs them; an old build answers its own
  # stop protocol). Finding 101: the runner stopped only "data" and "second data dir" before.
  stop_home() {
    local home="$1" lock dir old
    [[ -n "$home" && -d "$home" ]] || return 0
    while IFS= read -r -d '' lock; do
      dir="$(dirname "$lock")"
      OPENPAIRING_HOME="$home" timeout 60 "$BIN" --stop --data-dir "$dir" >/dev/null 2>&1 </dev/null || true
      if [[ -e "$lock" && -n "${E2E_BINARY_OLD_DIR:-}" && -d "${E2E_BINARY_OLD_DIR:-}" ]]; then
        for old in "$E2E_BINARY_OLD_DIR"/openpairing-*-linux-x64; do
          [[ -x "$old" && -e "$lock" ]] || continue
          OPENPAIRING_HOME="$home" timeout 60 "$old" --stop --data-dir "$dir" >/dev/null 2>&1 </dev/null || true
        done
      fi
    done < <(find "$home" -maxdepth 2 -name openpairing.lock -print0 2>/dev/null)
  }
  cleanup() {
    local status=$?
    trap - INT TERM EXIT
    # the specs stop the binary; whatever survived a crash or an interrupt is stopped by its own command
    OPENPAIRING_HOME="$BIN_HOME" "$BIN" --stop >/dev/null 2>&1 </dev/null || true
    OPENPAIRING_HOME="$BIN_HOME" "$BIN" --stop --data-dir "$BIN_HOME/second data dir" >/dev/null 2>&1 </dev/null || true
    stop_home "$BIN_HOME"
    [[ -n "${SYNC_HOME:-}" ]] && { OPENPAIRING_HOME="$SYNC_HOME" "$BIN" --stop >/dev/null 2>&1 </dev/null || true; stop_home "$SYNC_HOME"; }
    [[ -n "${LAN_HOME:-}" ]] && { OPENPAIRING_HOME="$LAN_HOME" "$BIN" --stop >/dev/null 2>&1 </dev/null || true; stop_home "$LAN_HOME"; }
    # Finding 101: the final check — nothing started from this run's own homes may still run. Matched by
    # the run's unique home paths only (never by name: a foreign OpenPairing is never flagged or touched).
    # Anything found fails the run, is listed, and is stopped (TERM, then KILL) so nothing outlives it.
    local left
    left="$(run_leftovers "$BIN_HOME" "${SYNC_HOME:-}" "${LAN_HOME:-}")"
    if [[ -n "$left" ]]; then
      echo -e "  ${RED}✗${NC} processes of this run still alive after every stop (finding 101):" >&2
      sed 's/^/      /' <<<"$left" >&2
      stop_leftovers "$BIN_HOME" "${SYNC_HOME:-}" "${LAN_HOME:-}"
      [[ "$status" == "0" ]] && status=1
    else
      ok "no process of this run left (checked by its homes)"
    fi
    echo "$left" >"$OUT_DIR/leftover-processes.txt"
    if [[ -n "${SYNC_HOME:-}" ]]; then
      [[ -d "$SYNC_HOME/data/logs" ]] && cp -r "$SYNC_HOME/data/logs" "$OUT_DIR/logs-sync" 2>/dev/null || true
      rm -r -- "$SYNC_HOME" </dev/null 2>/dev/null || true
    fi
    if [[ -n "${LAN_HOME:-}" ]]; then
      [[ -d "$LAN_HOME/data/logs" ]] && cp -r "$LAN_HOME/data/logs" "$OUT_DIR/logs-lan" 2>/dev/null || true
      rm -r -- "$LAN_HOME" </dev/null 2>/dev/null || true
    fi
    if declare -F sync_stop_hosted >/dev/null; then sync_stop_hosted; sync_stop_postgres; fi
    [[ -d "$BIN_HOME/data/logs" ]] && cp -r "$BIN_HOME/data/logs" "$OUT_DIR/logs" 2>/dev/null || true
    [[ -d "$BIN_HOME/second data dir/logs" ]] && cp -r "$BIN_HOME/second data dir/logs" "$OUT_DIR/logs-second" 2>/dev/null || true
    if [[ "${E2E_BINARY_KEEP:-}" == "1" ]]; then
      info "home kept (E2E_BINARY_KEEP=1): $BIN_HOME"
    else
      rm -r -- "$BIN_HOME" </dev/null 2>/dev/null || true
    fi
    summary "$status" "$PW_LOG"
    [[ -f "$OUT_DIR/playwright-sync.log" ]] && summary "$status" "$OUT_DIR/playwright-sync.log"
    [[ -f "$OUT_DIR/playwright-lan.log" ]] && summary "$status" "$OUT_DIR/playwright-lan.log"
    exit "$status"
  }
  trap cleanup EXIT
  trap 'on_signal INT 130' INT
  trap 'on_signal TERM 143' TERM
  info "home: $BIN_HOME (empty)"
  info "network: bwrap --unshare-net (loopback only)"
  echo "> ${PW_CMD[*]}"
  echo ""
  # Inside the namespace: prove there is no way out, then the specs.
  status=0
  # shellcheck disable=SC2016
  # Phase 5 C: a small disk of its own (a 400 MB tmpfs, inside the namespace only) for the full-disk spec.
  SMALL_DISK="$OUT_DIR/small-disk"
  mkdir -p "$SMALL_DISK"
  export E2E_BINARY_SMALL_DISK="$SMALL_DISK"
  run_playwright bwrap --dev-bind / / --size 419430400 --tmpfs "$SMALL_DISK" --unshare-net --die-with-parent -- bash -c '
    set -e
    links="$(tail -n +3 /proc/net/dev | cut -d: -f1 | tr -d " " | tr "\n" " ")"  # /proc/net is per namespace (/sys is the host'"'"'s bind mount)
    # A tunnel module loaded on the host (ipip, sit, gre, …) puts its fallback device (tunl0, sit0, …) into every
    # new namespace: down, without an address. Such a link is no way out; any other link is refused, and so is
    # any route that does not go through lo.
    for link in $links; do
      case "$link" in
        lo|tunl0|sit0|ip6tnl0|gre0|gretap0|erspan0|ip_vti0|ip6_vti0|ip6gre0) ;;
        *) echo "network namespace has links besides lo: $links" >&2; exit 3 ;;
      esac
    done
    routes="$(tail -n +2 /proc/net/route | cut -f1 | tr "\n" " ")"
    [[ -z "$routes" ]] || { echo "network namespace has IPv4 routes: $routes" >&2; exit 3; }
    if [[ -r /proc/net/ipv6_route ]]; then
      routes6="$(grep -v " lo\$" /proc/net/ipv6_route | tr -s " " | tr "\n" ";" || true)"
      [[ -z "$routes6" ]] || { echo "network namespace has IPv6 routes besides lo: $routes6" >&2; exit 3; }
    fi
    if timeout 3 bash -c "exec 3<>/dev/tcp/1.1.1.1/443" 2>/dev/null; then echo "a connection out succeeded: the network is not cut" >&2; exit 3; fi
    if getent hosts nodejs.org >/dev/null 2>&1; then echo "name resolution works: the network is not cut" >&2; exit 3; fi
    echo "  ✓ no network: no link out (only lo, fallback tunnel devices down), no route out, no name resolution"
    exec "$@"' bash "${PW_CMD[@]}" || status=$?

  # ── The sync pass (Phase 3b): the binary against a hosted server on the
  # host's loopback — outside the namespace, on a fresh home; the no-network
  # specs above keep theirs. E2E_BINARY_SYNC=0 leaves it out.
  STANDALONE="$PROJECT_DIR/node_modules/.cache/openpairing-offline/standalone"
  if [[ "${E2E_BINARY_SYNC:-1}" == "0" ]]; then
    info "sync pass left out (E2E_BINARY_SYNC=0)"
  elif [[ ! -f "$STANDALONE/server.js" ]]; then
    info "sync pass left out: no $STANDALONE (run without --no-build)"
  else
    # shellcheck source=e2e/sync/hosted-server.sh
    source "$PROJECT_DIR/e2e/sync/hosted-server.sh"
    sync_start_postgres "${E2E_SYNC_PG_CONTAINER:-openpairing2-e2e-binary-sync-pg}" "${E2E_SYNC_PG_PORT:-55513}" "$OUT_DIR"
    SYNC_PORT="${E2E_SYNC_HOSTED_PORT:-3612}"
    sync_start_hosted "$STANDALONE" "$SYNC_PORT" "$OUT_DIR" "$VERSION"
    SYNC_HOME="$(mktemp -d "${TMPDIR:-/tmp}/openpairing e2e sync.XXXXXX")"
    PW_LOG="$OUT_DIR/playwright-sync.log"
    echo "> sync pass: ${PW_CMD[*]} e2e/tests/binary/sync.spec.ts e2e/tests/binary/hello.spec.ts e2e/tests/binary/export-everything.spec.ts (hosted :$SYNC_PORT, network not cut)"
    export E2E_BINARY_HOME="$SYNC_HOME" E2E_BINARY_SYNC_HOSTED_URL="http://localhost:$SYNC_PORT" DATABASE_URL="$SYNC_DB_URL"
    run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/sync.spec.ts e2e/tests/binary/hello.spec.ts e2e/tests/binary/export-everything.spec.ts || status=$?
    PW_LOG="$OUT_DIR/playwright.log"
  fi

  # ── The LAN pass (Phase 4): `--lan`, reached through this PC's own non-loopback
  # address — outside the namespace (it has only lo), fresh home, the hello off.
  # E2E_BINARY_LAN=0 leaves it out.
  if [[ "${E2E_BINARY_LAN:-1}" == "0" ]]; then
    info "LAN pass left out (E2E_BINARY_LAN=0)"
  else
    LAN_HOME="$(mktemp -d "${TMPDIR:-/tmp}/openpairing e2e lan.XXXXXX")"
    PW_LOG="$OUT_DIR/playwright-lan.log"
    echo "> LAN pass: ${PW_CMD[*]} e2e/tests/binary/lan.spec.ts (network not cut)"
    E2E_BINARY_HOME="$LAN_HOME" E2E_BINARY_LAN=1 run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/lan.spec.ts || status=$?
    # Findings 87 / 88: then, in the same home (the port lan.spec.ts stored), the sweep.
    PW_LOG="$OUT_DIR/playwright-lan-sweep.log"
    echo "> LAN pass, part 2: ${PW_CMD[*]} e2e/tests/binary/lan-sweep.spec.ts"
    E2E_BINARY_HOME="$LAN_HOME" E2E_BINARY_LAN=1 run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/lan-sweep.spec.ts || status=$?
    PW_LOG="$OUT_DIR/playwright.log"
  fi
  exit "$status"
fi

# ─── 3. Windows VM ───────────────────────────────────────────────────────────
VM="${E2E_VM_DIR:-$PROJECT_DIR/scripts/offline/winvm}"
[[ -x "$VM/vm-start.sh" ]] || die "Windows test VM scripts not found in $VM (E2E_VM_DIR)"
if [[ -x "$VM/vm-check.sh" ]] && ! "$VM/vm-check.sh" >"$OUT_DIR/vm-check.txt" 2>&1; then
  sed 's/^/    /' "$OUT_DIR/vm-check.txt" >&2
  die "the Windows test VM is not ready (above): ./scripts/bootstrap-deploy.sh sets it up"
fi
set +e; vm_status_out="$("$VM/vm-status.sh" 2>&1)"; vm_state=$?; set -e
[[ "$vm_state" == "3" ]] || die "a VM is already running (vm-status $vm_state): one VM at a time; not touching it"
[[ "$vm_status_out" != *"another openpairing test VM"* ]] || die "another openpairing test VM is running (another data directory): one VM at a time; not touching it"
export E2E_VM_DIR="$VM"
GUEST_DIR='C:\op'
GUEST_EXE="$GUEST_DIR\\$(basename "$BIN")"
GUEST_DOWNLOAD="C:\\Users\\opadmin\\Downloads\\$(basename "$BIN")"
# A home whose path has a blank and umlauts (a user name such as "Jürgen Müller").
export E2E_BINARY_HOME='C:\Users\opadmin\AppData\Local\Test Jürgen Müller\OpenPairing'
export E2E_BINARY_GUEST_EXE="$GUEST_EXE"
export E2E_BINARY_HOST_PORT="${E2E_BINARY_HOST_PORT:-14000}"
PW_LOG="$OUT_DIR/playwright.log"
VM_STARTED=""
vm_ps() { "$VM/vm-ssh.sh" - ; }

cleanup() {
  local status=$?
  trap - INT TERM EXIT
  if [[ -n "$VM_STARTED" ]]; then
    info "Defender and firewall verdict, logs ..."
    vm_ps >"$OUT_DIR/windows-verdict.txt" 2>&1 <<PS || true
\$exe = '$GUEST_EXE'
"defender threats (Get-MpThreat): " + @(Get-MpThreat -ErrorAction SilentlyContinue).Count
"defender detections (Get-MpThreatDetection): " + @(Get-MpThreatDetection -ErrorAction SilentlyContinue).Count
"firewall rules naming openpairing: " + @(Get-NetFirewallApplicationFilter | ? { \$_.Program -like '*openpairing*' }).Count
"listeners of the exe:"; Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | ? { (Get-Process -Id \$_.OwningProcess -ErrorAction SilentlyContinue).Path -like '*openpairing*' } | Select LocalAddress,LocalPort | Format-Table | Out-String
"java.exe still running: " + @(Get-Process java -ErrorAction SilentlyContinue).Count
PS
    sed 's/^/    /' "$OUT_DIR/windows-verdict.txt" || true
    # Finding 101: nothing the run started may still run in the guest — the run's exe (C:\op, the
    # Downloads copy) and anything under its homes (the unpacked app's processes, the JVM). Listed,
    # stopped, and the run fails; checked before the VM goes down (stopping the VM would hide it).
    vm_ps >"$OUT_DIR/windows-leftovers.txt" 2>&1 <<PS || true
\$p = @(Get-CimInstance Win32_Process | ? { \$_.ExecutablePath -and (\$_.ExecutablePath -eq '$GUEST_EXE' -or \$_.ExecutablePath -eq '$GUEST_DOWNLOAD' -or \$_.ExecutablePath -like 'C:\Users\opadmin\AppData\Local\Test *') })
\$p | % { "LEFT " + \$_.ProcessId + " " + \$_.ExecutablePath }
\$p | % { Stop-Process -Force -Id \$_.ProcessId -ErrorAction SilentlyContinue }
"leftover processes: " + \$p.Count
PS
    if grep -q '^LEFT ' "$OUT_DIR/windows-leftovers.txt"; then
      echo -e "  ${RED}✗${NC} processes of this run still alive in the guest (finding 101):" >&2
      sed 's/^/      /' "$OUT_DIR/windows-leftovers.txt" >&2
      [[ "$status" == "0" ]] && status=1
    else
      ok "no process of this run left in the guest ($(tr -d '\r' <"$OUT_DIR/windows-leftovers.txt" | tail -1))"
    fi
    "$VM/vm-screenshot.sh" "$OUT_DIR/screen-end.png" >/dev/null 2>&1 || true
    mkdir -p "$OUT_DIR/guest-logs"
    "$VM/vm-copy-out.sh" "$E2E_BINARY_HOME\\data\\logs" "$OUT_DIR/guest-logs/" >/dev/null 2>&1 || true
    vm_ps >/dev/null 2>&1 <<'PS' || true
New-Item -ItemType Directory -Force C:\op\out | Out-Null; Copy-Item C:\op\run-*.log C:\op\out\ -ErrorAction SilentlyContinue
PS
    "$VM/vm-copy-out.sh" 'C:\op\out' "$OUT_DIR/guest-logs/" >/dev/null 2>&1 || true
    info "stopping the VM ..."
    "$VM/vm-stop.sh" >/dev/null 2>&1 || true
  fi
  [[ -n "${TLS_PID:-}" ]] && stop_group "$TLS_PID"
  declare -F sync_stop_hosted >/dev/null && { sync_stop_hosted; sync_stop_postgres; }
  summary "$status" "$PW_LOG"
  [[ -f "$OUT_DIR/playwright-sync.log" ]] && summary "$status" "$OUT_DIR/playwright-sync.log"
  [[ -f "$OUT_DIR/playwright-lan.log" ]] && summary "$status" "$OUT_DIR/playwright-lan.log"
  exit "$status"
}
trap cleanup EXIT
trap 'on_signal INT 130' INT
trap 'on_signal TERM 143' TERM

# Finding 75: the tunnels' host ports must be free before a run. Tunnels of this VM directory left by
# an earlier run are ours to stop (the VM is not running, checked above); anything else on the first
# ports is reported, and the run moves its first port past it.
"$VM/vm-forward.sh" --stop >/dev/null 2>&1 || true
for _ in $(seq 1 20); do
  held=""
  for p in $(seq "$E2E_BINARY_HOST_PORT" $((E2E_BINARY_HOST_PORT + 9))); do
    ss -Hltn "sport = :$p" | grep -q . && held="$p" && break
  done
  [[ -z "$held" ]] && break
  info "host port $held is held by another program: tunnels start at $((held + 1))"
  export E2E_BINARY_HOST_PORT=$((held + 1))
done
ok "tunnel ports $E2E_BINARY_HOST_PORT..$((E2E_BINARY_HOST_PORT + 9)) free"

info "starting the Windows VM ..."
VM_STARTED="1"
"$VM/vm-start.sh" | tail -1
"$VM/vm-copy-in.sh" "$BIN" "$GUEST_DIR\\" >/dev/null
"$VM/vm-copy-in.sh" "$BIN" 'C:\Users\opadmin\Downloads\' >/dev/null
ok "exe copied in ($GUEST_EXE)"

# SmartScreen: the downloaded copy (Mark of the Web), opened through Explorer like a double click.
info "SmartScreen: opening the downloaded copy (Mark of the Web) through Explorer ..."
vm_ps >/dev/null <<PS
Set-Content -LiteralPath '$GUEST_DOWNLOAD' -Stream Zone.Identifier -Value "[ZoneTransfer]\`r\`nZoneId=3\`r\`nHostUrl=https://example.org/$(basename "$BIN")"
PS
"$VM/vm-run-gui.sh" 'C:\Windows\explorer.exe' "$GUEST_DOWNLOAD" >/dev/null 2>&1 || true
sleep 10
"$VM/vm-screenshot.sh" "$OUT_DIR/smartscreen.png" >/dev/null 2>&1 || true
vm_ps >"$OUT_DIR/smartscreen.txt" 2>&1 <<PS || true
\$started = @(Get-Process -ErrorAction SilentlyContinue | ? { \$_.Path -eq '$GUEST_DOWNLOAD' })
\$ss = @(Get-Process smartscreen -ErrorAction SilentlyContinue)
"downloaded copy running: " + \$started.Count
"smartscreen.exe running: " + \$ss.Count
"windows: " + ((Get-Process | ? { \$_.MainWindowTitle } | % { \$_.ProcessName + ': ' + \$_.MainWindowTitle }) -join ' | ')
# leave nothing behind for the functional run: a started copy is stopped by its own command, the dialog closed
if (\$started.Count -gt 0) { \$env:OPENPAIRING_NO_PAUSE = '1'; & '$GUEST_DOWNLOAD' --stop | Out-Null }
Get-Process -ErrorAction SilentlyContinue | ? { \$_.Path -eq '$GUEST_DOWNLOAD' } | Stop-Process -Force
\$ss | Stop-Process -Force -ErrorAction SilentlyContinue
PS
sed 's/^/    /' "$OUT_DIR/smartscreen.txt"
ok "SmartScreen step recorded (screenshot $OUT_DIR/smartscreen.png)"

# No internet for the functional run: the guest's default routes go (SSH from the host stays: it is on-link).
vm_ps >"$OUT_DIR/network.txt" 2>&1 <<'PS'
Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false
Get-NetRoute -DestinationPrefix '::/0' -ErrorAction SilentlyContinue | Remove-NetRoute -Confirm:$false
$out = Test-NetConnection 1.1.1.1 -Port 443 -WarningAction SilentlyContinue -InformationLevel Quiet
"connection out: $out"
if ($out) { exit 3 }
PS
ok "guest network cut ($(tr -d '\r' < "$OUT_DIR/network.txt" | tail -1))"

echo "> ${PW_CMD[*]}"
echo ""
status=0
run_playwright "${PW_CMD[@]}" || status=$?

# ── The sync pass on Windows (finding 76): the binary in the guest against a
# hosted server on the host, reached at https://10.0.2.2:<port> through a TLS
# front with a throwaway CA (the guest is not on the host's loopback, and the
# sync client wants https there). Fresh home; E2E_BINARY_SYNC=0 leaves it out.
STANDALONE="$PROJECT_DIR/node_modules/.cache/openpairing-offline/standalone"
if [[ "${E2E_BINARY_SYNC:-1}" == "0" ]]; then
  info "sync pass left out (E2E_BINARY_SYNC=0)"
elif [[ ! -f "$STANDALONE/server.js" ]]; then
  info "sync pass left out: no $STANDALONE (run without --no-build)"
else
  # shellcheck source=e2e/sync/hosted-server.sh
  source "$PROJECT_DIR/e2e/sync/hosted-server.sh"
  sync_start_postgres "${E2E_SYNC_PG_CONTAINER:-openpairing2-e2e-binary-sync-pg}" "${E2E_SYNC_PG_PORT:-55513}" "$OUT_DIR"
  SYNC_PORT="${E2E_SYNC_HOSTED_PORT:-3612}"
  TLS_PORT="${E2E_SYNC_TLS_PORT:-3613}"
  sync_start_hosted "$STANDALONE" "$SYNC_PORT" "$OUT_DIR" "$VERSION"
  TLS_DIR="$OUT_DIR/tls"
  mkdir -p "$TLS_DIR"
  start_in_group TLS_PID node "$PROJECT_DIR/e2e/binary/tls-front.mjs" "$TLS_DIR" "$TLS_PORT" "http://127.0.0.1:$SYNC_PORT" >"$OUT_DIR/tls-front.log" 2>&1 \
    || die "could not start the TLS front"
  for _ in $(seq 1 30); do grep -q "tls-front ready" "$OUT_DIR/tls-front.log" && break; sleep 1; done
  curl -fsS --cacert "$TLS_DIR/ca.pem" -o /dev/null "https://127.0.0.1:$TLS_PORT/api/health" || die "TLS front does not answer (log: $OUT_DIR/tls-front.log)"
  ok "TLS front :$TLS_PORT (test CA $TLS_DIR/ca.pem) -> hosted :$SYNC_PORT"
  # The main pass's guest logs (race hand-over times …) before the home changes: the clean-up copies the last home's.
  mkdir -p "$OUT_DIR/guest-logs/main"
  "$VM/vm-copy-out.sh" "$E2E_BINARY_HOME\\data\\logs" "$OUT_DIR/guest-logs/main/" >/dev/null 2>&1 || true
  "$VM/vm-copy-in.sh" "$TLS_DIR/ca.pem" "$GUEST_DIR\\" >/dev/null
  export E2E_BINARY_GUEST_EXTRA_CA="$GUEST_DIR\\ca.pem"
  export E2E_BINARY_HOME='C:\Users\opadmin\AppData\Local\Test Sync\OpenPairing'
  export E2E_BINARY_SYNC_HOSTED_URL="http://localhost:$SYNC_PORT" E2E_BINARY_SYNC_CONNECT_URL="https://10.0.2.2:$TLS_PORT" DATABASE_URL="$SYNC_DB_URL"
  PW_LOG="$OUT_DIR/playwright-sync.log"
  echo "> sync pass: ${PW_CMD[*]} e2e/tests/binary/sync.spec.ts e2e/tests/binary/hello.spec.ts e2e/tests/binary/export-everything.spec.ts (hosted :$SYNC_PORT behind https://10.0.2.2:$TLS_PORT)"
  run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/sync.spec.ts e2e/tests/binary/hello.spec.ts e2e/tests/binary/export-everything.spec.ts || status=$?
  stop_group "$TLS_PID"
  sync_stop_hosted
  sync_stop_postgres
  PW_LOG="$OUT_DIR/playwright.log"
fi

# ── The LAN pass on Windows (Phase 4): `--lan` on guest port 3002, reached from
# the host through QEMU's forward 127.0.0.1:13002 → guest NIC (the guest sees the
# peer 10.0.2.2: another device); the default firewall's first-start behaviour
# is recorded. Fresh home. E2E_BINARY_LAN=0 leaves it out.
if [[ "${E2E_BINARY_LAN:-1}" == "0" ]]; then
  info "LAN pass left out (E2E_BINARY_LAN=0)"
else
  mkdir -p "$OUT_DIR/guest-logs/before-lan"
  "$VM/vm-copy-out.sh" "$E2E_BINARY_HOME\\data\\logs" "$OUT_DIR/guest-logs/before-lan/" >/dev/null 2>&1 || true
  export E2E_BINARY_HOME='C:\Users\opadmin\AppData\Local\Test LAN\OpenPairing'
  PW_LOG="$OUT_DIR/playwright-lan.log"
  echo "> LAN pass: ${PW_CMD[*]} e2e/tests/binary/lan.spec.ts (guest :3002 via host :13002)"
  E2E_BINARY_LAN=1 run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/lan.spec.ts || status=$?
  PW_LOG="$OUT_DIR/playwright-lan-sweep.log"
  echo "> LAN pass, part 2: ${PW_CMD[*]} e2e/tests/binary/lan-sweep.spec.ts"
  E2E_BINARY_LAN=1 run_playwright npx playwright test --config e2e/playwright.config.ts e2e/tests/binary/lan-sweep.spec.ts || status=$?
  PW_LOG="$OUT_DIR/playwright.log"
fi
exit "$status"
