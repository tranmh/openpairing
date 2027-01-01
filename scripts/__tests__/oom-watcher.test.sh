#!/bin/sh
# Tests for scripts/oom-watcher.sh.
# Runs the watcher in --test mode, pipes synthesized log lines, counts the
# ALERT markers it emits to stderr.
#
# Usage: scripts/__tests__/oom-watcher.test.sh

set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WATCHER="$ROOT/scripts/oom-watcher.sh"
PASS=0
FAIL=0

run_case() {
  name="$1"
  expected_alerts="$2"
  state_dir="$(mktemp -d)"

  # In --test mode the script reads stdin, processes each line, and writes
  # "ALERT:" to stderr instead of calling msmtp.
  alerts="$(STATE_DIR="$state_dir" \
    OOM_DEDUP_WINDOW_MINUTES=60 \
    "$WATCHER" --test 2>&1 1>/dev/null | grep -c '^ALERT:' || true)"

  rm -rf "$state_dir"

  if [ "$alerts" = "$expected_alerts" ]; then
    printf '  PASS: %s (alerts=%s)\n' "$name" "$alerts"
    PASS=$((PASS + 1))
  else
    printf '  FAIL: %s — expected %s alerts, got %s\n' "$name" "$expected_alerts" "$alerts" >&2
    FAIL=$((FAIL + 1))
  fi
}

echo "Running oom-watcher tests..."

# ── Case 1: a complete V8 OOM episode produces exactly ONE alert ────────
run_case "single OOM episode → one alert" 1 <<'EOF'
[DWZ Sync] DWZ data is missing or stale, running sync...
<--- Last few GCs --->
[60:0x187d8000]    97981 ms: Mark-Compact 507.4 MB
<--- JS stacktrace --->
FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
 1: 0xe42d60 node::OOMErrorHandler
Aborted (core dumped)
EOF

# ── Case 2: only "Aborted (core dumped)" without OOM context → no alert ─
# We deliberately ignore bare aborts to avoid false positives from other
# SIGABRT causes (assertion failures, segfaults via abort, etc.).
run_case "bare 'Aborted (core dumped)' → no alert" 0 <<'EOF'
some unrelated message
Aborted (core dumped)
EOF

# ── Case 3: alternate "JavaScript heap out of memory" phrasing ──────────
run_case "JavaScript heap out of memory phrasing" 1 <<'EOF'
[DWZ Sync] running...
JavaScript heap out of memory
EOF

# ── Case 4: dedup within window — two OOMs back-to-back, one alert ──────
run_case "dedup within window" 1 <<'EOF'
FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
[restart]
FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
EOF

# ── Case 5: non-matching lines → no alerts ──────────────────────────────
run_case "ordinary logs → no alert" 0 <<'EOF'
[DWZ Sync] DWZ data is fresh, skipping startup sync.
[Backup] OK
GET /api/health 200 in 4ms
EOF

# ── Case 6: heap limit phrase appears mid-line, matching is substring ───
run_case "matches heap limit substring anywhere on line" 1 <<'EOF'
2026-04-25T22:00:00 stderr FATAL ERROR: Reached heap limit Allocation failed
EOF

echo
if [ "$FAIL" -eq 0 ]; then
  printf 'oom-watcher tests: %s passed.\n' "$PASS"
  exit 0
else
  printf 'oom-watcher tests: %s passed, %s FAILED.\n' "$PASS" "$FAIL" >&2
  exit 1
fi
