#!/usr/bin/env bash
# Parallel offline (argos) translation for the argos-backed locales.
# Four single-thread workers avoid the thread-contention overhead that makes a
# single all-core ctranslate2 process thrash. force-argos skips Google entirely
# (no 429 overhead). Resumable: each locale skips files that already exist.
set -u
cd "$(dirname "$0")/../.."

LOG=/tmp/i18n-argos.log
: > "$LOG"

# argos-backed locales (ar already done in a prior run; resume skips it anyway)
ARGOS=(ar az bg ca zh cs da fi el id it ja lt nl pl pt ru sk sv tr uk vi)

drive() {
  local code="$1"
  echo "[$(date +%H:%M:%S)] START $code" >> "$LOG"
  I18N_FORCE_ARGOS=1 OMP_NUM_THREADS=1 python3 scripts/i18n/gen_all.py "$code" >> "$LOG" 2>&1
  echo "[$(date +%H:%M:%S)] DONE  $code" >> "$LOG"
}
export -f drive
export LOG

printf "%s\n" "${ARGOS[@]}" | xargs -P 4 -I {} bash -c 'drive "$@"' _ {}
echo "[$(date +%H:%M:%S)] ARGOS ALL DONE" >> "$LOG"
