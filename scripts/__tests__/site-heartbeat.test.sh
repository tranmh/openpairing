#!/bin/sh
# Tests for scripts/site-heartbeat.sh — the `--evaluate` health decision.
#
# The critical regression case: every HEALTHY frontpage embeds the whole
# next-intl message bundle as escaped JSON, so the error-page strings
# (\"title\":\"Etwas ist schiefgelaufen\") are always in the body. Only the
# RENDERED form (>marker< as element text) may alert — a naive substring
# match would mail the admin every hour.
#
# In `--evaluate <code> <body_file>` mode the script skips curl and — with
# TEST_MODE=1 — emits "ALERT: <subject>" on stderr instead of mailing (same
# seam as db-backup.sh / oom-watcher.sh).
#
# Usage: scripts/__tests__/site-heartbeat.test.sh

set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$ROOT/scripts/site-heartbeat.sh"
TMPDIR_TESTS="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_TESTS"' EXIT
PASS=0
FAIL=0

# make_body <name> <content...> — write a body fixture, echo its path
make_body() {
  name="$1"; shift
  printf '%s' "$*" > "$TMPDIR_TESTS/$name"
  echo "$TMPDIR_TESTS/$name"
}

# run_case <name> <expected_exit> <expected_alerts> <http_code> <body_file>
run_case() {
  name="$1"; expected_exit="$2"; expected_alerts="$3"; code="$4"; body="$5"

  out="$(TEST_MODE=1 "$SCRIPT" --evaluate "$code" "$body" 2>&1 1>/dev/null)"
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

echo "Running site-heartbeat tests..."

# ── healthy page: 200 + i18n bundle escape present → NO alert ────────────
# This is the false-positive regression guard: the escaped JSON form of the
# error title is on every healthy page and must not trigger.
HEALTHY="$(make_body healthy.html '<!DOCTYPE html><html lang="de"><body><h1>Turniere</h1><script>self.__next_f.push("{\"errorPage\":{\"title\":\"Etwas ist schiefgelaufen\",\"description\":\"...\"},\"genericError\":\"Etwas ist schiefgelaufen.\"}")</script></body></html>')"
run_case "200 + bundle-escaped error strings → healthy" 0 0 200 "$HEALTHY"

# ── rendered error boundary (DE, default locale) → alert ─────────────────
DE_ERR="$(make_body de-error.html '<html><body><h1 class="bg-h1" style="font-size:32px">Etwas ist schiefgelaufen</h1></body></html>')"
run_case "200 + rendered DE error boundary → alert" 1 1 200 "$DE_ERR"

# ── rendered error boundary (EN) → alert ─────────────────────────────────
EN_ERR="$(make_body en-error.html '<html><body><h1>Something went wrong</h1></body></html>')"
run_case "200 + rendered EN error boundary → alert" 1 1 200 "$EN_ERR"

# ── Next.js default error screen (no error.tsx could render) → alert ─────
NEXT_ERR="$(make_body next-error.html '<html><body><h2>Application error: a server-side exception has occurred while loading openpairing.org</h2></body></html>')"
run_case "200 + Next.js default error screen → alert" 1 1 200 "$NEXT_ERR"

# ── non-200 statuses → alert regardless of body ──────────────────────────
run_case "500 → alert" 1 1 500 "$HEALTHY"
run_case "502 → alert" 1 1 502 "$HEALTHY"

# ── transport failure (curl code 000, empty body) → alert ────────────────
EMPTY="$(make_body empty.html '')"
run_case "000 (unreachable) → alert" 1 1 000 "$EMPTY"

# ── 200 with unrelated content → healthy ─────────────────────────────────
PLAIN="$(make_body plain.html '<html><body>ok</body></html>')"
run_case "200 + plain body → healthy" 0 0 200 "$PLAIN"

echo ""
echo "site-heartbeat tests: $PASS passed, $FAIL failed"
[ "$FAIL" = "0" ] || exit 1
