#!/bin/sh
# Tests for scripts/elo_fetch.sh — flag parsing + config preflight, no network.
#
# elo_fetch.sh downloads FIDE rating-list zips on a local (unblocked) machine
# and pushes them to prod's token-authed /api/internal/fide-import endpoint.
# All of that is network/ssh work, which these tests never exercise: every
# case runs with TEST_MODE=1, the seam that makes the script stop right
# after flag validation + config checks, before touching curl or ssh.
#
# Usage: sh scripts/__tests__/elo-fetch.test.sh

set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/elo_fetch.sh"
PASS=0
FAIL=0

# A scratch PATH dir with stub curl/unzip, used only for the --check-config
# "secret set" case so the assertion doesn't depend on what's installed on
# the machine running the test suite.
STUB_BIN="$(mktemp -d)"
cat > "$STUB_BIN/curl" <<'EOF'
#!/bin/sh
exit 0
EOF
cat > "$STUB_BIN/unzip" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$STUB_BIN/curl" "$STUB_BIN/unzip"

cleanup_stub() {
  rm -rf "$STUB_BIN"
}
trap cleanup_stub EXIT

# run_case <name> <expected_exit> [env_var=value ...] -- <script args...>
# Everything before the literal "--" is passed to `env`; everything after is
# passed to elo_fetch.sh. TEST_MODE=1 is always injected.
run_case() {
  name="$1"; expected_exit="$2"; shift 2
  env_args=""
  script_args=""
  seen_dashdash=0
  for arg in "$@"; do
    if [ "$seen_dashdash" = "1" ]; then
      script_args="$script_args $arg"
    elif [ "$arg" = "--" ]; then
      seen_dashdash=1
    else
      env_args="$env_args $arg"
    fi
  done

  # shellcheck disable=SC2086
  out="$(env $env_args TEST_MODE=1 "$SCRIPT" $script_args 2>&1)"
  actual_exit=$?

  if [ "$actual_exit" = "$expected_exit" ]; then
    printf '  PASS: %s (exit=%s)\n' "$name" "$actual_exit"
    PASS=$((PASS + 1))
  else
    printf '  FAIL: %s — expected exit=%s, got exit=%s\n' "$name" "$expected_exit" "$actual_exit" >&2
    printf '        output: %s\n' "$out" >&2
    FAIL=$((FAIL + 1))
  fi
}

echo "Running elo_fetch.sh tests..."

# ── --help → exit 0 ─────────────────────────────────────────────────────
run_case "--help → exit 0" 0 -- --help

# ── unknown flag → exit 2 ───────────────────────────────────────────────
run_case "unknown flag → exit 2" 2 -- --frobnicate

# ── bad --types entry → exit 2 ──────────────────────────────────────────
run_case "--types quantum → exit 2" 2 -- --types quantum

# ── --check-config with FIDE_IMPORT_SECRET set (stubbed curl/unzip) → 0 ──
run_case "--check-config, secret set → exit 0" 0 \
  "PATH=$STUB_BIN:$PATH" FIDE_IMPORT_SECRET=s3cret -- --check-config

# ── --check-config with FIDE_IMPORT_SECRET unset → exit 1 with error line ─
name="--check-config, secret unset → exit 1 + error line"
out="$(env -u FIDE_IMPORT_SECRET "PATH=$STUB_BIN:$PATH" TEST_MODE=1 "$SCRIPT" --check-config 2>&1)"
actual_exit=$?
error_lines="$(printf '%s\n' "$out" | grep -c 'FIDE_IMPORT_SECRET is not set' || true)"
if [ "$actual_exit" = "1" ] && [ "$error_lines" -ge 1 ]; then
  printf '  PASS: %s (exit=%s errors=%s)\n' "$name" "$actual_exit" "$error_lines"
  PASS=$((PASS + 1))
else
  printf '  FAIL: %s — expected exit=1 with >=1 error line, got exit=%s errors=%s\n' \
    "$name" "$actual_exit" "$error_lines" >&2
  printf '        output: %s\n' "$out" >&2
  FAIL=$((FAIL + 1))
fi

# ── missing FIDE_IMPORT_SECRET without --dry-run → exit 1 ──────────────
run_case "missing secret, no --dry-run → exit 1" 1 -u FIDE_IMPORT_SECRET --

# ── --proxy without a value → exit 2 ────────────────────────────────────
run_case "--proxy without value → exit 2" 2 -- --dry-run --proxy

# ── --proxy with an unsupported scheme → exit 2 ─────────────────────────
run_case "--proxy ftp://… → exit 2" 2 -- --dry-run --proxy ftp://127.0.0.1:21

# ── --proxy with a scheme-less value → exit 2 ───────────────────────────
run_case "--proxy without scheme → exit 2" 2 -- --dry-run --proxy 127.0.0.1:9050

# ── --proxy socks5h://… accepted and reported ───────────────────────────
name="--proxy socks5h://… → exit 0 + proxy reported"
out="$(env TEST_MODE=1 "$SCRIPT" --dry-run --proxy socks5h://127.0.0.1:9050 2>&1)"
actual_exit=$?
if [ "$actual_exit" = "0" ] && printf '%s' "$out" | grep -q 'proxy=socks5h://127.0.0.1:9050'; then
  printf '  PASS: %s (exit=%s)\n' "$name" "$actual_exit"
  PASS=$((PASS + 1))
else
  printf '  FAIL: %s — expected exit=0 + proxy in output, got exit=%s\n' "$name" "$actual_exit" >&2
  printf '        output: %s\n' "$out" >&2
  FAIL=$((FAIL + 1))
fi

# ── --proxy credentials are never echoed to the log ─────────────────────
name="--proxy user:pass@… → credentials redacted in output"
out="$(env TEST_MODE=1 "$SCRIPT" --dry-run --proxy http://alice:hunter2@proxy.example:3128 2>&1)"
actual_exit=$?
if [ "$actual_exit" = "0" ] \
  && ! printf '%s' "$out" | grep -q 'hunter2' \
  && printf '%s' "$out" | grep -q 'proxy=http://\*\*\*@proxy.example:3128'; then
  printf '  PASS: %s (exit=%s)\n' "$name" "$actual_exit"
  PASS=$((PASS + 1))
else
  printf '  FAIL: %s — expected exit=0 + redacted proxy, got exit=%s\n' "$name" "$actual_exit" >&2
  printf '        output: %s\n' "$out" >&2
  FAIL=$((FAIL + 1))
fi

echo
if [ "$FAIL" -eq 0 ]; then
  printf 'elo_fetch tests: %s passed.\n' "$PASS"
  exit 0
else
  printf 'elo_fetch tests: %s passed, %s FAILED.\n' "$PASS" "$FAIL" >&2
  exit 1
fi
