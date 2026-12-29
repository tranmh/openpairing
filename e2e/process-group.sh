# shellcheck shell=bash
# ─── Process groups of the e2e runners ──────────────────────────────────────
# Sourced by e2e/run.sh and e2e/binary/run-binary.sh: the one way they start a
# long-running child (a dev server, Playwright) and stop it again.
#
# A child started here runs in its own session (setsid), so its process group
# id is its pid: `npm run dev` forks `next dev`, which forks next-server;
# `npx playwright` forks the runner, which forks workers. Signalling only the
# first pid would leave the rest running. Everything here signals that group —
# and only that group, never something this script did not start.
#
# Why in the background: bash defers a trap until a FOREGROUND child exits, so
# a Ctrl-C / SIGTERM to a runner whose Playwright runs in the foreground waits
# for the whole test run. `run_in_group` + `wait` keeps the runner responsive;
# its INT / TERM trap calls `signal_group`, then exits into the EXIT teardown.
#
# Needs: setsid (util-linux), ps.

# start_in_group <var> <cmd…>: start cmd in its own session, in the background,
# with this shell's stdin (a background job's is /dev/null otherwise) and
# stdout / stderr. Sets <var> to its process group id, or to "" when setsid is
# missing or the child did not become a group leader (then it is stopped by
# pid). Redirect the call to send its output elsewhere:
#   start_in_group DEV_PID npm run dev >"$log" 2>&1
start_in_group() {
  local __var="$1"; shift
  printf -v "$__var" '%s' ""
  command -v setsid &>/dev/null || return 1
  setsid "$@" <&0 &
  local pid=$!
  # setsid makes the child the leader of a new session and process group.
  # Until it has (or if it never does), pid is not a group id and must never
  # be signalled as one — before setsid runs it is still in OUR group.
  # (setsid does not fork when its caller is not a group leader, as a
  # background job is not, so pid is the group id.)
  local pgid=""
  for _ in $(seq 1 20); do
    pgid="$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')"
    [[ "$pgid" == "$pid" ]] && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.1
  done
  if [[ "$pgid" != "$pid" ]]; then
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 1
    fi
    # Exited already (as a group leader or not): nothing to signal, but its
    # exit status is still there for `wait`.
  fi
  printf -v "$__var" '%s' "$pid"
}

# group_alive <pgid>: is any process of the group still alive?
group_alive() { [[ -n "${1:-}" ]] && kill -0 -- "-$1" 2>/dev/null; }

# signal_group <pgid> <SIG>: send SIG to the whole group, then wait for its
# leader (our child) to be reaped.
signal_group() {
  [[ -n "${1:-}" ]] || return 0
  kill "-$2" -- "-$1" 2>/dev/null || true
  wait "$1" 2>/dev/null || true
}

# stop_group <pgid>: SIGTERM to the group, up to 10 s, then SIGKILL; reaps the
# leader. Returns at once for an empty or dead group — also one already reaped
# (`wait` then fails: never fatal under `set -e`, so a teardown always finishes).
stop_group() {
  local pgid="${1:-}"
  group_alive "$pgid" || { [[ -n "$pgid" ]] && { wait "$pgid" 2>/dev/null || true; }; return 0; }
  kill -TERM -- "-$pgid" 2>/dev/null || true
  for _ in $(seq 1 20); do
    group_alive "$pgid" || break
    sleep 0.5
  done
  if group_alive "$pgid"; then
    echo "  process group $pgid still running after 10s — sending SIGKILL" >&2
    kill -KILL -- "-$pgid" 2>/dev/null || true
  fi
  wait "$pgid" 2>/dev/null || true
}

# wait_group <pgid>: wait for the group leader; prints nothing, returns its
# exit status (a signal arriving meanwhile runs the trap first).
wait_group() {
  local status=0
  wait "$1" || status=$?
  return "$status"
}
