#!/usr/bin/env bash
# Orchestrates full message + help translation for every target locale.
#   - argos locales run 4-wide, one OpenMP thread each (4-core box).
#   - google locales (no argos model) run concurrently; they are network-bound.
# Re-runnable: each locale driver overwrites its own files.
set -u
cd "$(dirname "$0")/../.."

LOG=/tmp/i18n-run.log
: > "$LOG"

# argos-backed locales (have offline models)
ARGOS=(ar az bg ca zh cs da fi el id it ja lt nl pl pt ru sk sv tr uk vi)
# google-backed locales (argos lacks a model)
GOOGLE=(hy bs hr mk sr)

drive() {
  local code="$1"
  echo "[$(date +%H:%M:%S)] START $code" >> "$LOG"
  OMP_NUM_THREADS=1 python3 scripts/i18n/gen_messages.py "$code" >> "$LOG" 2>&1
  OMP_NUM_THREADS=1 python3 scripts/i18n/gen_help.py "$code" >> "$LOG" 2>&1
  echo "[$(date +%H:%M:%S)] DONE  $code" >> "$LOG"
}
export -f drive
export LOG

# google group in the background (network-bound, low CPU)
printf "%s\n" "${GOOGLE[@]}" | xargs -P 6 -I {} bash -c 'drive "$@"' _ {} &
GPID=$!

# argos group, 4-wide
printf "%s\n" "${ARGOS[@]}" | xargs -P 4 -I {} bash -c 'drive "$@"' _ {}

wait $GPID
echo "[$(date +%H:%M:%S)] ALL DONE" >> "$LOG"
