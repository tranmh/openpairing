#!/usr/bin/env bash
# Finding 101 (docs/plans/offline-single-binary.md): the processes a binary run
# started and left behind, found by the run's OWN unique directories only —
# never by name, so a foreign OpenPairing (another worktree's run, the user's
# own binary) is never flagged or touched.
#
# A process belongs to the run when its environment names one of the run's
# homes (OPENPAIRING_HOME=<home>: every launcher the specs and the runner start,
# old builds included, and their servers inherit it) or a data directory inside
# one (OPENPAIRING_DATA_DIR=<home>/…), or when its executable lies in one (the
# unpacked app: its node, the JaVaFo JVM). Only this user's /proc entries are
# readable; others are skipped.
#
# Sourced by e2e/binary/run-binary.sh; also runnable: leftovers.sh <dir>…

# run_leftovers <dir>…: prints "<pid> <command line>" per process of the run.
run_leftovers() {
  local pid environ exe cmd dir hit
  for pid in $(ls /proc | grep -E '^[0-9]+$'); do
    [[ "$pid" == "$$" || "$pid" == "$BASHPID" ]] && continue
    environ="$( { tr '\0' '\n' <"/proc/$pid/environ"; } 2>/dev/null)" && [[ -n "$environ" ]] || continue
    exe="$(readlink "/proc/$pid/exe" 2>/dev/null || true)"
    hit=""
    for dir in "$@"; do
      [[ -n "$dir" ]] || continue
      if grep -Fqx "OPENPAIRING_HOME=$dir" <<<"$environ" \
        || grep -Fq "OPENPAIRING_DATA_DIR=$dir/" <<<"$environ" \
        || [[ "$exe" == "$dir/"* ]]; then
        hit=1
        break
      fi
    done
    [[ -n "$hit" ]] || continue
    cmd="$( { tr '\0' ' ' <"/proc/$pid/cmdline"; } 2>/dev/null || true)"
    echo "$pid ${cmd:-?}"
  done
}

# stop_leftovers <dir>…: SIGTERM, up to 10 s, then SIGKILL, for the run's processes.
stop_leftovers() {
  local pids
  pids="$(run_leftovers "$@" | cut -d' ' -f1)"
  [[ -n "$pids" ]] || return 0
  # shellcheck disable=SC2086
  kill -TERM $pids 2>/dev/null || true
  for _ in $(seq 1 20); do
    [[ -z "$(run_leftovers "$@")" ]] && return 0
    sleep 0.5
  done
  pids="$(run_leftovers "$@" | cut -d' ' -f1)"
  # shellcheck disable=SC2086
  [[ -n "$pids" ]] && kill -KILL $pids 2>/dev/null || true
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  run_leftovers "$@"
fi
