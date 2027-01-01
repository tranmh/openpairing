#!/bin/sh
# Tests for scripts/db-backup.sh — config preflight (`--check-config`).
#
# The preflight exists so a backup that can't record a heartbeat never passes
# silently: when BACKUP_STATUS_SECRET is unset the script must fail loud
# (non-zero exit + an admin alert) instead of just logging "skipping".
#
# In `--check-config` mode the script runs ONLY the secret preflight, does no
# pg_dump, and — in TEST_MODE — emits "ALERT: <subject>" to stderr instead of
# sending mail (same seam as scripts/oom-watcher.sh --test).
#
# Usage: scripts/__tests__/db-backup.test.sh

set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/db-backup.sh"
PASS=0
FAIL=0

# run_case <name> <expected_exit> <expected_alerts> [SECRET_ENV ...]
# The remaining args (if any) are passed verbatim to `env` so a case can set or
# unset BACKUP_STATUS_SECRET.
run_case() {
  name="$1"; expected_exit="$2"; expected_alerts="$3"; shift 3

  # "$@" first so any `env` options (e.g. `-u VAR`) precede the TEST_MODE=1
  # assignment — GNU env stops option parsing at the first operand.
  out="$(env "$@" TEST_MODE=1 "$SCRIPT" --check-config 2>&1 1>/dev/null)"
  actual_exit=$?
  alerts="$(printf '%s\n' "$out" | grep -c '^ALERT:' || true)"

  ok=1
  [ "$actual_exit" = "$expected_exit" ] || ok=0
  [ "$alerts" = "$expected_alerts" ] || ok=0

  if [ "$ok" = "1" ]; then
    printf '  PASS: %s (exit=%s alerts=%s)\n' "$name" "$actual_exit" "$alerts"
    PASS=$((PASS + 1))
  else
    printf '  FAIL: %s — expected exit=%s alerts=%s, got exit=%s alerts=%s\n' \
      "$name" "$expected_exit" "$expected_alerts" "$actual_exit" "$alerts" >&2
    FAIL=$((FAIL + 1))
  fi
}

echo "Running db-backup config-preflight tests..."

# ── secret present → preflight passes silently ──────────────────────────
run_case "secret set → exit 0, no alert" 0 0 BACKUP_STATUS_SECRET=s3cret

# ── secret empty string → fail loud ─────────────────────────────────────
run_case "secret empty → exit 1, one alert" 1 1 BACKUP_STATUS_SECRET=

# ── secret entirely unset → fail loud ───────────────────────────────────
# `env -u` removes the var from the environment the script sees.
run_case "secret unset → exit 1, one alert" 1 1 -u BACKUP_STATUS_SECRET

# ── dump-args seam: BACKUP_EXCLUDE_TABLE_DATA → --exclude-table-data ─────
# run_dump_args_case <name> <exclude_env_value> <expected_output>
run_dump_args_case() {
  name="$1"; value="$2"; expected="$3"

  out="$(env BACKUP_EXCLUDE_TABLE_DATA="$value" "$SCRIPT" --print-dump-args 2>/dev/null)"
  if [ "$out" = "$expected" ]; then
    printf '  PASS: %s\n' "$name"
    PASS=$((PASS + 1))
  else
    printf '  FAIL: %s — expected [%s], got [%s]\n' "$name" "$expected" "$out" >&2
    FAIL=$((FAIL + 1))
  fi
}

run_dump_args_case "no exclusions → no dump args" "" ""

# Table names must come out double-quoted so pg_dump keeps the camel case.
run_dump_args_case "single table → one quoted arg" \
  "RatingListEntry" \
  '--exclude-table-data="RatingListEntry"'

# Comma+space separated (the YAML folded-scalar shape from docker-compose.yml).
run_dump_args_case "comma+space list → one arg per table" \
  "RatingListEntry, LegacyDwzGame" \
  '--exclude-table-data="RatingListEntry"
--exclude-table-data="LegacyDwzGame"'

echo
if [ "$FAIL" -eq 0 ]; then
  printf 'db-backup tests: %s passed.\n' "$PASS"
  exit 0
else
  printf 'db-backup tests: %s passed, %s FAILED.\n' "$PASS" "$FAIL" >&2
  exit 1
fi
