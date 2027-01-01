#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Interactive defensive deploy to root@openpairing01.
#
# Drives the seven-step deploy described in
# docs/plans/prod-deploy-script.md.
#
# PROD NEVER BUILDS. The image is built once, locally (step 0a), smoke-
# tested locally (step 0b), then shipped as a compressed archive and
# docker-loaded on prod (step 6). The 2026-07-27 outage is why: an on-prod
# 'next build' (Babel path, no cgroup cap on 'docker build') ate all RAM on
# the 4 GB box, swap-thrashed the host until sshd stopped answering, and
# took the live site down. The heaviest thing prod does now is gunzip.
#
#   0  preflight       (lint, test, build — local only)
#   0a image build      (local 'compose --profile prod build app' — this IS
#                        the image that ships in step 6)
#   0b runtime smoke    (ephemeral postgres + app container locally, runs
#                        'prisma migrate deploy' on a fresh DB, polls
#                        /api/health — catches container-runtime bugs that
#                        docker build cannot see: failing migrations, missing
#                        env vars, startup crashes, schema/migration drift)
#   0c offline binaries (build both from the same commit, sign them with
#                        scripts/offline/sign.sh — Windows: Authenticode,
#                        Linux: a detached .sig — and verify the signatures,
#                        smoke the signed files with no network — Linux
#                        always, Windows in the test VM — and write the
#                        release: manifest.json + SHA256SUMS, the .sig and
#                        the public certificate)
#   1  push            (origin/master)
#   2  capture state   (PREV_REMOTE_SHA, PREV_IMAGE_ID)
#   2a resource check  (RAM / CPU / disk on prod)
#   3  DB backup       (existing db-backup.sh inside its container)
#   4  code transfer   (tarball + scp + extract; .env preserved)
#   5  tag image       (rollback tag)
#   6  ship image & roll (docker save|gzip → scp → docker load → up -d --no-build)
#   7  health + smoke  (internal + external + manual prompt)
#   7a offline downloads (upload to downloads/.new-<release>/, check, switch
#                        downloads/current atomically, drop the old release)
#   8  post-deploy cleanup (keep last N rollback tags, prune old build cache)
#
# Default behaviour: prompt before every transition.
#
# Step picker: after the start (before step 0) the deploy lists every step
# with its estimated time — what this PC measured on the last deploy
# ($DEPLOY_WORK_DIR/step-timings), else a rough estimate — and lets the
# operator toggle optional ones by number: audit, type-check, lint, unit
# tests, the local 'next build', the container smoke (0b), the offline
# binaries (0c + 7a) or only their Linux / Windows smoke, and the cleanup (8).
# All on by default except the Windows binary smoke (~35 min in the test VM).
# Deselected steps are logged loudly and kept in the state file
# (SKIPPED_STEPS). With --yes or without a terminal the list is only printed;
# choose with --skip / --with.
# Flags:
#   --yes        non-interactive deploy. Skips per-step prompts AND the
#                manual smoke checklist. Prompts that survive --yes are
#                limited to genuinely destructive choice points: prod
#                working-tree overwrite, post-failure rollback/continue
#                decisions, DB restore. Anything routine (backup, image
#                tag, build, roll, cleanup) auto-proceeds.
#   --skip <steps>
#                deselect optional steps (comma-separated keys: audit,
#                typecheck, lint, test, build, smoke, offline, linux-smoke,
#                windows-smoke, cleanup); the interactive picker starts from
#                this selection. A deselected windows-smoke needs no test VM.
#   --with <steps>
#                select steps that are off by default (windows-smoke).
#   --rollback   read /tmp/openpairing2-deploy.last and run rollback flow.
#                The offline downloads are not rolled back (only the current
#                release is kept); it says which release stays served and
#                how to bring /download in line.
#   --cleanup    reclaim disk on prod (docker prune + builder prune); no deploy.
#   --skip-offline-binaries
#                deploy the site only: no binary build, smoke or upload (steps
#                0c / 7a); /download keeps showing the release already on
#                the server.
#   --skip-windows-smoke
#                ship the Windows binary although it was not smoke-tested
#                (only accepted when the Windows test VM is not ready —
#                scripts/offline/winvm/vm-check.sh says why).
#   --skip-signing
#                ship the binaries unsigned (as before signing existed; logged
#                as a warning). Without it step 0c signs both with
#                scripts/offline/sign.sh (key pair outside the repo, set up by
#                scripts/bootstrap-deploy.sh) — or with the operator's own
#                OPENPAIRING_SIGN_COMMAND when that is set (plus
#                OPENPAIRING_SIGN_TRUSTED=1 for a certificate from a public CA).
#   --dry-run    run every local step, but print each remote command (ssh,
#                with the script it is fed), transfer (scp), 'git push' and
#                the external curl instead of running them; remote reads
#                answer with placeholders. Own state / lock file, so a real
#                --rollback state is never overwritten. Never creates a key
#                or signs: the binaries are built unsigned and the signing
#                that would run is printed.
#
# State: /tmp/openpairing2-deploy.last (KEY=VALUE; sourced for --rollback).
# Lock:  /tmp/openpairing2-deploy.lock.
# Large local files (code tarball, image archive): $DEPLOY_WORK_DIR, on disk —
# /tmp may be a RAM disk.
#
# A fresh clone / another PC: ./scripts/bootstrap-deploy.sh --check lists what
# is missing (system packages, npm ci, engines, the Windows test VM, ssh), and
# without --check sets it up. Step 0 runs that check first.
# ──────────────────────────────────────────────────────────

set -euo pipefail
IFS=$'\n\t'

# ─── Configuration (edit at top, no env-var indirection) ──
# LOCAL_REPO is derived, not configured: the primary checkout of the repo this
# script lives in, wherever it is cloned. `--git-common-dir` resolves to the
# primary checkout's .git even when the script is run from a worktree, so the
# step-0 "not a worktree" guard still holds.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
if ! GIT_COMMON_DIR="$(git -C "$SCRIPT_DIR" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"; then
  echo "ABORT: $SCRIPT_DIR is not inside a git repository" >&2
  exit 1
fi
LOCAL_REPO="$(cd "$(dirname "$GIT_COMMON_DIR")" && pwd -P)"
REMOTE_HOST="root@openpairing01"
REMOTE_PATH="/root/work/swiss-manager"
EXTERNAL_HEALTH_URL="https://openpairing.org/api/health"
COMPOSE_PROFILE="prod"
APP_SERVICE="app"
DB_SERVICE="db"
DB_BACKUP_SERVICE="db-backup"
APP_CONTAINER="openpairing2_app"
IMAGE_NAME="swiss-manager-app"
HEALTH_TIMEOUT_SECONDS=240
LOCK_FILE_LOCAL="/tmp/openpairing2-deploy.lock"
STATE_FILE="/tmp/openpairing2-deploy.last"

# Offline binaries (steps 0c / 7a, docs/plans/offline-single-binary.md
# Phase 2b). Caddy serves them from ${REMOTE_PATH}/downloads/current
# (Caddyfile, docker-compose.yml); the app reads only its manifest.json.
# The Windows test VM: scripts in the repository, its data (ISO, base image,
# key) in one directory outside it — OPENPAIRING_WINVM_DIR, default defined in
# scripts/offline/winvm/vm-common.sh; set up by scripts/bootstrap-deploy.sh.
WINDOWS_VM_SCRIPTS="$SCRIPT_DIR/offline/winvm"
BOOTSTRAP="$SCRIPT_DIR/bootstrap-deploy.sh"
# Signing of the offline binaries (step 0c; docs/plans/offline-single-binary.md,
# "Code signing"): the key pair lives outside the repository
# (${OPENPAIRING_SIGN_DIR:-~/.config/openpairing/signing}).
SIGN_SCRIPT="$SCRIPT_DIR/offline/sign.sh"
SIGN_SETUP="$SCRIPT_DIR/offline/sign-setup.sh"
# The code tarball (step 4) and the image archive (step 6, ~0.5-1.5 GB) are
# written here, not to /tmp (often a RAM disk).
DEPLOY_WORK_DIR="${DEPLOY_WORK_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/openpairing/deploy}"
# Free disk that must remain on prod after the upload (step 2a's floor).
DOWNLOADS_RESERVE_BYTES=$(( 2 * 1024 * 1024 * 1024 ))

# Resource thresholds (Step 2a)
DISK_ROOT_WARN_GB=5
DISK_ROOT_ABORT_GB=2
DISK_DOCKER_WARN_GB=8
DISK_DOCKER_ABORT_GB=3
MEM_AVAIL_WARN_MB=1500
MEM_AVAIL_ABORT_MB=800
LOAD_PER_CPU_WARN=2.0

# Post-deploy cleanup (Step 8). Each deploy leaves a ~1.5 GB rollback image
# on prod. Without bounds, disk grows per deploy until manual `--cleanup` is
# run. Defaults keep enough headroom to roll back to the previous deploy
# *and* the one before it.
#
# Build cache: deploys no longer create build cache on prod (the image is
# built locally and docker-loaded). The bounded prune remains to drain
# legacy cache from the on-prod-build era and to cap cache from OTHER
# compose projects on the same box (pgnize) without nuking it outright —
# `--max-used-space` keeps the most-recently-used layers up to the cap.
KEEP_ROLLBACK_TAGS=2
BUILD_CACHE_MAX_GB=5

# ─── Step picker (shown after the start; docs/plans/prod-deploy-script.md,
#     "Choosing the steps") ──
# One entry per task: key | optional (0 = always runs, 1 = optional and on by
# default, 2 = optional and off by default) | rough estimate
# in seconds (used until this PC has measured the task) | label.
# The estimates come from a warm run on an 8-core PC (2026-12-21); every
# deploy measures each task it runs (prompt waits left out) and the next
# deploy shows that time instead — $DEPLOY_WORK_DIR/step-timings.
# linux-smoke / windows-smoke are part of "offline" and need it.
DEPLOY_TASKS=(
  "preflight|0|20|Step 0   checks: branch, clean tree, prerequisites, ssh, prisma generate"
  "audit|1|15|Step 0   npm audit fix"
  "typecheck|1|60|Step 0   type-check (tsc --noEmit) - the only gate for type errors"
  "lint|1|60|Step 0   lint (eslint)"
  "test|1|180|Step 0   unit tests (vitest)"
  "build|1|60|Step 0   local 'next build' (step 0a runs it again inside Docker)"
  "image|0|120|Step 0a  Docker image build (cold: 5-10 min)"
  "smoke|1|60|Step 0b  container smoke: fresh DB, migrations, /api/health"
  "offline|1|180|Step 0c+7a offline binaries: build, sign, upload to /download"
  "linux-smoke|1|360|Step 0c    Linux binary smoke (network cut)"
  "windows-smoke|2|2100|Step 0c    Windows binary smoke in the test VM"
  "remote|0|240|Step 1-6 push, prod state, DB backup, code + image transfer, roll"
  "health|0|30|Step 7   health checks (+ manual smoke checklist)"
  "cleanup|1|20|Step 8   post-deploy cleanup (old rollback tags, build cache)"
)
declare -A TASK_ON=()     # key → 0 when deselected (unset = on)
declare -A LAST_SECS=()   # key → seconds measured by an earlier deploy
declare -A RUN_SECS=()    # key → seconds measured by this deploy
# The measured times; set by main() for a real deploy only (a sourced test or
# a dry run never writes it).
TIMINGS_FILE=""
SKIP_TASKS=""             # --skip <key,key,…>
WITH_TASKS=""             # --with <key,key,…>

# task_field <key> <n>: field n (1 key, 2 optional, 3 estimate, 4 label).
task_field() {
  local entry
  for entry in "${DEPLOY_TASKS[@]}"; do
    if [[ "${entry%%|*}" == "$1" ]]; then
      cut -d'|' -f"$2" <<<"$entry"
      return 0
    fi
  done
  return 1
}
task_keys() { local e; for e in "${DEPLOY_TASKS[@]}"; do echo "${e%%|*}"; done; }
optional_task_keys() { local k; for k in $(task_keys); do is_optional_task "$k" && echo "$k"; done; return 0; }
is_optional_task() { [[ "$(task_field "$1" 2 2>/dev/null)" == [12] ]]; }
is_default_off_task() { [[ "$(task_field "$1" 2 2>/dev/null)" == 2 ]]; }

# task_on <key>: the task runs (not deselected; a smoke of the offline
# binaries also needs the binaries).
task_on() {
  [[ "${TASK_ON[$1]:-1}" == 1 ]] || return 1
  case "$1" in
    linux-smoke|windows-smoke) [[ "${TASK_ON[offline]:-1}" == 1 && ${SKIP_OFFLINE_BINARIES:-0} -eq 0 ]] ;;
    *) return 0 ;;
  esac
}

# ─── Flags ──
ASSUME_YES=0
MODE=deploy
DRY_RUN=0
SKIP_OFFLINE_BINARIES=0
SKIP_WINDOWS_SMOKE=0
SKIP_SIGNING=0

usage() {
  cat >&2 <<EOF
Usage: $0 [--yes] [--dry-run] [--skip <steps>] [--with <steps>] [--skip-offline-binaries | --skip-windows-smoke --skip-signing] [--rollback | --cleanup]

  A fresh clone / another PC: ./scripts/bootstrap-deploy.sh (--check to only list what is missing)

  After the start a deploy lists its steps with their estimated time; optional
  ones can be toggled there (default: all on except windows-smoke). Not shown
  with --yes or without a terminal: use --skip / --with.

  --yes                    skip per-step prompts (destructive ops still confirm)
  --skip <steps>           deselect optional steps, comma-separated:
                           $(optional_task_keys | paste -sd, | sed 's/,/, /g')
  --with <steps>           select steps that are off by default: $(for k in $(optional_task_keys); do is_default_off_task "$k" && echo "$k"; done | paste -sd, | sed 's/,/, /g')
  --dry-run                print remote commands and transfers instead of running them
  --skip-offline-binaries  deploy the site only; the downloads on the server stay as they are
  --skip-windows-smoke     with windows-smoke selected: ship the Windows binary unsmoked if the test VM is not ready
  --skip-signing           ship the offline binaries unsigned (default: signed by scripts/offline/sign.sh)
  --rollback               restore from saved state in $STATE_FILE
  --cleanup                reclaim disk on prod (docker system prune + builder prune); no deploy
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes)      ASSUME_YES=1; shift ;;
    --rollback) MODE=rollback; shift ;;
    --cleanup)  MODE=cleanup; shift ;;
    --dry-run)  DRY_RUN=1; shift ;;
    --skip-offline-binaries) SKIP_OFFLINE_BINARIES=1; shift ;;
    --skip-windows-smoke)    SKIP_WINDOWS_SMOKE=1; shift ;;
    --skip-signing)          SKIP_SIGNING=1; shift ;;
    --skip)
      [[ $# -ge 2 ]] || { echo "--skip needs a list of steps" >&2; usage; exit 1; }
      SKIP_TASKS="${SKIP_TASKS:+$SKIP_TASKS,}$2"; shift 2 ;;
    --skip=*)   SKIP_TASKS="${SKIP_TASKS:+$SKIP_TASKS,}${1#--skip=}"; shift ;;
    --with)
      [[ $# -ge 2 ]] || { echo "--with needs a list of steps" >&2; usage; exit 1; }
      WITH_TASKS="${WITH_TASKS:+$WITH_TASKS,}$2"; shift 2 ;;
    --with=*)   WITH_TASKS="${WITH_TASKS:+$WITH_TASKS,}${1#--with=}"; shift ;;
    -h|--help)  usage; exit 0 ;;
    *) echo "Unknown arg: $1" >&2; usage; exit 1 ;;
  esac
done

# --skip / --with names: checked here, before the lock (apply_skip_flags
# applies them).
for _flag in skip with; do
  if [[ $_flag == skip ]]; then _list="$SKIP_TASKS"; else _list="$WITH_TASKS"; fi
  IFS=', ' read -r -a _skip_keys <<<"$_list"
  for _k in "${_skip_keys[@]}"; do
    [[ -z "$_k" ]] || is_optional_task "$_k" || {
      echo "--$_flag $_k: not an optional step. Optional: $(optional_task_keys | paste -sd, | sed 's/,/, /g')" >&2
      exit 1
    }
  done
done
unset _flag _list _skip_keys _k

if [[ $DRY_RUN -eq 1 ]]; then
  # Never touch a real deploy's lock or its --rollback state.
  LOCK_FILE_LOCAL="/tmp/openpairing2-deploy.dry-run.lock"
  STATE_FILE="/tmp/openpairing2-deploy.dry-run.last"
fi

# ─── Helpers ──
log()  { echo "[$(date '+%H:%M:%S')] $*" >&2; }

step() {
  local n="$1"; shift
  echo >&2
  echo "═══════════════════════════════════════════════════════════════" >&2
  echo "  Step $n: $*" >&2
  echo "═══════════════════════════════════════════════════════════════" >&2
}

# confirm "prompt" [--always-prompt]
# Returns 0 on y/Y. With --yes, auto-yes unless --always-prompt is given.
confirm() {
  local prompt="$1"
  local always_prompt=0
  shift || true
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --always-prompt) always_prompt=1 ;;
    esac
    shift
  done
  if [[ $ASSUME_YES -eq 1 && $always_prompt -eq 0 ]]; then
    log "AUTO-YES: $prompt"
    return 0
  fi
  local ans=""
  prompt_read ans "$prompt [y/N] "
  [[ "$ans" =~ ^[yY]$ ]]
}

# confirm with a literal phrase (e.g. "restore"). Always prompts.
confirm_phrase() {
  local prompt="$1" expected="$2"
  local ans=""
  prompt_read ans "$prompt (type '$expected' to confirm) "
  [[ "$ans" == "$expected" ]]
}

# prompt_read <var> <prompt>: read one answer; the time spent waiting for it
# is left out of the step timings (PROMPT_SECONDS).
PROMPT_SECONDS=0
prompt_read() {
  local -n _answer="$1"
  local t0=$SECONDS
  read -r -p "$2" _answer || _answer=""
  PROMPT_SECONDS=$(( PROMPT_SECONDS + SECONDS - t0 ))
}

abort() { log "ABORT: $*"; exit 1; }

# --dry-run: say what would run. A caller that feeds the remote command a
# script on stdin (`ssh … bash -s`) sets FEEDS_SCRIPT=1, and the script is
# printed too, so the dry run shows every command the server would execute.
# (Explicit, not "stdin is not a terminal": a dry run under a pipe must not
# block reading it.)
# (Callers set `local IFS=' '` before expanding "$*": the script's IFS
# starts with a newline.)
dry_run_print() {
  log "[dry-run] $*"
  if [[ "${FEEDS_SCRIPT:-0}" == 1 ]]; then
    sed 's/^/[dry-run]   | /' >&2 || true
  fi
}

ssh_remote() {
  if [[ $DRY_RUN -eq 1 ]]; then
    local IFS=' '
    dry_run_print "ssh $REMOTE_HOST $*"
    return 0
  fi
  ssh -o ServerAliveInterval=30 -o BatchMode=yes -o ConnectTimeout=15 "$REMOTE_HOST" "$@"
}

scp_remote() {
  if [[ $DRY_RUN -eq 1 ]]; then
    local IFS=' '
    dry_run_print "scp $*"
    return 0
  fi
  scp -o ServerAliveInterval=30 -o BatchMode=yes -o ConnectTimeout=15 "$@"
}

# remote_read <placeholder> <ssh args…>: a remote command whose output the
# deploy reads. In --dry-run it prints the command and answers <placeholder>.
remote_read() {
  local placeholder="$1"; shift
  if [[ $DRY_RUN -eq 1 ]]; then
    local IFS=' '
    dry_run_print "ssh $REMOTE_HOST $*"
    printf '%s\n' "$placeholder"
    return 0
  fi
  ssh_remote "$@"
}

# Run `docker compose --profile prod ...` on the remote in $REMOTE_PATH.
remote_compose() {
  ssh_remote "cd '$REMOTE_PATH' && docker compose --profile '$COMPOSE_PROFILE' $*"
}

record_state() {
  local key="$1" value="$2"
  printf '%s=%q\n' "$key" "$value" >> "$STATE_FILE"
}

# Cleanup runs on every exit. Safe to call before the lock is acquired.
LOCK_HELD=0
# Step 0b runtime-smoke resource names. Globals (not locals) so the EXIT
# trap below can tear them down whether step 0b returned cleanly, aborted,
# or was Ctrl-C'd. Earlier implementation used a RETURN trap scoped to
# step_0b's locals — but bash RETURN traps fire on EVERY subsequent
# function return, and nounset blew up referencing the now-out-of-scope
# locals after step 8.
SMOKE_NET=""
SMOKE_DB_NAME=""
SMOKE_APP_NAME=""
# Step 0c's release directory (hard links into dist-offline/ + manifest.json
# + SHA256SUMS), shipped by step 7a.
OFFLINE_RELEASE_DIR=""
OFFLINE_RELEASE_VERSION=""
cleanup() {
  local rc=$?
  if [[ -n "$OFFLINE_RELEASE_DIR" && -d "$OFFLINE_RELEASE_DIR" ]]; then
    rm -r -- "$OFFLINE_RELEASE_DIR" || true
  fi
  if [[ -n "${TARBALL:-}" && -f "$TARBALL" ]]; then
    rm -f "$TARBALL" || true
  fi
  if [[ -n "${IMAGE_ARCHIVE:-}" && -f "$IMAGE_ARCHIVE" ]]; then
    rm -f "$IMAGE_ARCHIVE" || true
  fi
  # Idempotent smoke teardown — docker rm -f on a missing container/network
  # is a no-op once stderr is silenced. Safe to call from any exit path.
  if [[ -n "$SMOKE_APP_NAME" || -n "$SMOKE_DB_NAME" ]]; then
    docker rm -f "$SMOKE_APP_NAME" "$SMOKE_DB_NAME" >/dev/null 2>&1 || true
  fi
  if [[ -n "$SMOKE_NET" ]]; then
    docker network rm "$SMOKE_NET" >/dev/null 2>&1 || true
  fi
  if [[ $LOCK_HELD -eq 1 ]]; then
    rm -f "$LOCK_FILE_LOCAL" || true
  fi
  if [[ $rc -ne 0 && $MODE == "deploy" ]]; then
    log "Deploy did not complete cleanly (exit=$rc). State preserved at $STATE_FILE — '$0 --rollback' is available."
  fi
}
trap cleanup EXIT

acquire_lock() {
  # Atomic lock acquisition: noclobber refuses to overwrite an existing file.
  # Closes the TOCTOU window between checking for the lock and creating it.
  if ! ( set -o noclobber; echo "$$" > "$LOCK_FILE_LOCAL" ) 2>/dev/null; then
    log "Deploy lock exists at $LOCK_FILE_LOCAL (pid $(cat "$LOCK_FILE_LOCAL" 2>/dev/null || echo unknown))"
    log "  If no other deploy is running, remove the stale lock with:"
    log "    rm $LOCK_FILE_LOCAL"
    exit 1
  fi
  LOCK_HELD=1
}

# Polls Docker's healthcheck on the app container until 'healthy' or timeout.
wait_for_health() {
  local deadline=$(( $(date +%s) + HEALTH_TIMEOUT_SECONDS ))
  log "Waiting for $APP_CONTAINER to report healthy (timeout ${HEALTH_TIMEOUT_SECONDS}s)..."
  while [[ $(date +%s) -lt $deadline ]]; do
    local status
    # Inner `|| echo missing` handles the "container not yet created" case.
    # No outer suppression — real ssh errors (auth/network) propagate normally
    # and the next loop iteration will see them as unset/empty status.
    status=$(remote_read healthy "docker inspect --format '{{.State.Health.Status}}' '$APP_CONTAINER' 2>/dev/null || echo missing")
    case "$status" in
      healthy)
        log "Container is healthy."
        return 0
        ;;
      unhealthy)
        log "Container reports unhealthy. Recent logs:"
        remote_compose "logs --tail=80 $APP_SERVICE" >&2 || true
        return 1
        ;;
      starting|missing|"")
        printf '.' >&2
        sleep 5
        ;;
      *)
        log "Unexpected health status '$status'; retrying."
        sleep 5
        ;;
    esac
  done
  echo >&2
  log "Healthcheck timed out after ${HEALTH_TIMEOUT_SECONDS}s. Last logs:"
  remote_compose "logs --tail=120 $APP_SERVICE" >&2 || true
  return 1
}

# Hits /api/health from inside the container (skips Caddy + Cloudflare).
check_health_internal() {
  log "Internal health check against http://localhost:3000/api/health (from inside container)..."
  remote_compose "exec -T $APP_SERVICE node -e \"fetch('http://localhost:3000/api/health').then(r=>{process.exit(r.ok?0:1)}).catch(()=>process.exit(1))\""
}

# Hits the public URL from this machine (exercises DNS, Cloudflare, Caddy, app).
check_health_external() {
  log "External health check against $EXTERNAL_HEALTH_URL (from this machine)..."
  if [[ $DRY_RUN -eq 1 ]]; then
    log "[dry-run] curl --fail $EXTERNAL_HEALTH_URL"
    return 0
  fi
  curl --fail --silent --show-error --max-time 10 -o /dev/null "$EXTERNAL_HEALTH_URL"
}

# bootstrap_flags: the scope of the prerequisites, from the deploy's flags (one per line).
bootstrap_flags() {
  if [[ $SKIP_OFFLINE_BINARIES -eq 1 ]]; then echo "--no-offline-binaries"; return 0; fi
  if [[ $SKIP_WINDOWS_SMOKE -eq 1 ]] || ! task_on windows-smoke; then echo "--no-windows-vm"; fi
  # No key pair needed: unsigned, or the operator's own signing command.
  if [[ $SKIP_SIGNING -eq 1 || -n "${OPENPAIRING_SIGN_COMMAND:-}" ]]; then echo "--no-signing"; fi
}

# Step 0's prerequisite check (scripts/bootstrap-deploy.sh --check). Missing
# pieces: offer to run the bootstrap (interactive only), else abort with the
# exact command. Never under --yes: the bootstrap may install packages and
# download / build a Windows VM. Never under --dry-run either: the bootstrap
# creates the signing key pair, and a dry run creates nothing.
check_prerequisites() {
  local flags=()
  mapfile -t flags < <(bootstrap_flags)
  local cmd
  cmd="$(IFS=' '; echo "$BOOTSTRAP${flags[*]:+ ${flags[*]}}")"
  log "Checking this PC's deploy prerequisites ($(IFS=' '; echo "$BOOTSTRAP --check${flags[*]:+ ${flags[*]}}")) ..."
  if "$BOOTSTRAP" --check "${flags[@]}" >&2; then
    return 0
  fi
  if [[ $ASSUME_YES -eq 0 && $DRY_RUN -eq 0 && -t 0 ]] && confirm "Prerequisites missing (above). Run '$cmd' now?"; then
    "$BOOTSTRAP" "${flags[@]}" || abort "Bootstrap did not complete — fix what it reports, then redeploy"
    return 0
  fi
  abort "Prerequisites missing (listed above). Set them up with: $cmd   (then run the deploy again)"
}

# Step 0c, before the build: who signs the binaries. Sets SIGNING to
#   none      --skip-signing (or a dry run: nothing is signed, nothing created)
#   operator  OPENPAIRING_SIGN_COMMAND was set by the operator: it is used as is
#   default   scripts/offline/sign.sh with the key pair of sign-setup.sh
# and aborts — before minutes of building — when the default cannot sign.
SIGNING=none
decide_signing() {
  if [[ $SKIP_SIGNING -eq 1 ]]; then
    SIGNING=none
    log "################################################################"
    log "WARNING: --skip-signing: the offline binaries ship UNSIGNED"
    log "WARNING: (no Authenticode signature on the .exe, no .sig for the Linux file)."
    log "################################################################"
    return 0
  fi
  if [[ -n "${OPENPAIRING_SIGN_COMMAND:-}" ]]; then
    SIGNING=operator
    log "Signing with the operator's OPENPAIRING_SIGN_COMMAND=$OPENPAIRING_SIGN_COMMAND (OPENPAIRING_SIGN_TRUSTED=${OPENPAIRING_SIGN_TRUSTED:-<unset>})."
  else
    SIGNING=default
    local out
    if ! out="$("$SIGN_SETUP" --check 2>&1)"; then
      printf '%s\n' "$out" | sed 's/^/    /' >&2
      abort "Cannot sign the offline binaries (see above). Set up the key pair: $BOOTSTRAP (or $SIGN_SETUP), or deploy with --skip-signing to ship them unsigned."
    fi
    log "Signing with $SIGN_SCRIPT ($(sed -n 's/^ok *SHA-256 fingerprint /certificate SHA-256 /p' <<<"$out"))."
  fi
  if [[ $DRY_RUN -eq 1 ]]; then
    log "[dry-run] the binaries are built UNSIGNED; a real deploy signs each one ($SIGNING):"
    log "[dry-run]   OPENPAIRING_SIGN_COMMAND=${OPENPAIRING_SIGN_COMMAND:-$SIGN_SCRIPT} <file> <target>, then $SIGN_SCRIPT --verify"
    SIGNING=none
  fi
}

# Step 0c, after the build and before the smoke: every file of the build is
# the one the build reported (size + SHA-256 of dist-offline/manifest.json —
# nothing changed it after signing), and its signature verifies.
verify_signed_binaries() {
  local lines=() line name target sha kind
  mapfile -t lines < <(node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    for (const f of m.files) console.log([f.name, f.target, f.sha256, f.signature ?? "none"].join("\t"));
  ' dist-offline/manifest.json) || abort "Cannot read dist-offline/manifest.json"
  [[ ${#lines[@]} -gt 0 ]] || abort "dist-offline/manifest.json lists no files"
  for line in "${lines[@]}"; do
    IFS=$'\t' read -r name target sha kind <<<"$line"
    [[ "$(sha256sum "dist-offline/$name" | cut -d' ' -f1)" == "$sha" ]] \
      || abort "dist-offline/$name changed after the build signed it (SHA-256 differs from dist-offline/manifest.json) — nothing has been pushed"
    case "$SIGNING" in
      default)
        [[ "$kind" != none ]] || abort "$name was not signed although signing was on — nothing has been pushed"
        "$SIGN_SCRIPT" --verify "dist-offline/$name" "$target" >&2 \
          || abort "The signature of $name does not verify — nothing has been pushed" ;;
      operator)
        [[ "$kind" != none ]] || abort "$name was not signed by OPENPAIRING_SIGN_COMMAND — nothing has been pushed"
        log "$name: signed by the operator's command ($kind); verifying it is that command's job" ;;
      none)
        log "$name: unsigned" ;;
    esac
  done
}

# Windows test VM usable? Prints vm-check.sh's report on failure.
windows_vm_ready() {
  local out
  if out="$("$WINDOWS_VM_SCRIPTS/vm-check.sh" 2>&1)"; then
    return 0
  fi
  printf '%s\n' "$out" | sed 's/^/    /' >&2
  return 1
}

# ─── Step timings and the step picker ──

# fmt_duration <seconds>: "45s", "4m 05s", "1h 02m".
fmt_duration() {
  local s="$1"
  if (( s < 60 )); then printf '%ds' "$s"
  elif (( s < 3600 )); then printf '%dm %02ds' $(( s / 60 )) $(( s % 60 ))
  else printf '%dh %02dm' $(( s / 3600 )) $(( s % 3600 / 60 ))
  fi
}

# Seconds a task is expected to take: measured by an earlier deploy, else the
# rough estimate of DEPLOY_TASKS.
task_estimate() {
  if [[ -n "${LAST_SECS[$1]:-}" ]]; then echo "${LAST_SECS[$1]}"; else task_field "$1" 3; fi
}

load_timings() {
  [[ -n "$TIMINGS_FILE" && -f "$TIMINGS_FILE" ]] || return 0
  local key secs
  while IFS=' ' read -r key secs; do
    [[ "$key" =~ ^[a-z-]+$ && "$secs" =~ ^[0-9]+$ ]] || continue
    task_field "$key" 1 >/dev/null || continue
    LAST_SECS[$key]=$secs
  done <"$TIMINGS_FILE"
}

# note_timing <key> <seconds>: add to this deploy's time of <key> and save the
# measured times (earlier values kept for the tasks this deploy did not run).
note_timing() {
  local key="$1" secs="$2"
  (( secs >= 0 )) || secs=0
  RUN_SECS[$key]=$(( ${RUN_SECS[$key]:-0} + secs ))
  [[ -n "$TIMINGS_FILE" && $DRY_RUN -eq 0 ]] || return 0
  local k tmp
  mkdir -p "$(dirname "$TIMINGS_FILE")" || return 0
  tmp="$TIMINGS_FILE.tmp.$$"
  {
    echo "# Seconds per deploy step, measured by scripts/deploy.sh (last run: $(date '+%Y-%m-%d %H:%M'))."
    for k in $(task_keys); do
      if [[ -n "${RUN_SECS[$k]:-}" ]]; then echo "$k ${RUN_SECS[$k]}"
      elif [[ -n "${LAST_SECS[$k]:-}" ]]; then echo "$k ${LAST_SECS[$k]}"
      fi
    done
  } >"$tmp" && mv -f "$tmp" "$TIMINGS_FILE" || rm -f "$tmp"
}

# timed <key> <command…>: run the command, note its time under <key>. Time
# spent waiting at a prompt and the time of nested `timed` calls (noted under
# their own keys) are left out.
TIMED_CHILD=0
timed() {
  local key="$1"; shift
  local t0=$SECONDS p0=$PROMPT_SECONDS outer_child=$TIMED_CHILD
  TIMED_CHILD=0
  "$@"
  local busy=$(( SECONDS - t0 - (PROMPT_SECONDS - p0) ))
  local own=$(( busy - TIMED_CHILD ))
  TIMED_CHILD=$(( outer_child + busy ))
  note_timing "$key" "$own"
}

# optional_task <key> <command…>: run a deselectable part of a step, or say it
# was deselected.
optional_task() {
  local key="$1"; shift
  if task_on "$key"; then
    timed "$key" "$@"
  else
    log "SKIPPED (deselected): $(task_field "$key" 4 | sed 's/^Step [^ ]* *//')"
  fi
}

# The default selection: steps marked off by default (DEPLOY_TASKS field 2 = 2)
# deselected. Only a real deploy's select_steps applies it — a step function a
# test drives directly runs every task it reaches.
apply_default_selection() {
  local k
  for k in $(optional_task_keys); do
    is_default_off_task "$k" && TASK_ON[$k]=0
  done
  return 0
}

# Applies --skip, --with and the flags that deselect a step; aborts on an
# unknown key.
apply_skip_flags() {
  local keys=() k flag list value
  for flag in skip with; do
    if [[ $flag == skip ]]; then list="$SKIP_TASKS"; value=0; else list="$WITH_TASKS"; value=1; fi
    IFS=', ' read -r -a keys <<<"$list"
    for k in "${keys[@]}"; do
      [[ -n "$k" ]] || continue
      if ! is_optional_task "$k"; then
        if task_field "$k" 1 >/dev/null; then
          abort "--$flag $k: this step always runs (optional: $(optional_task_keys | paste -sd, | sed 's/,/, /g'))"
        fi
        abort "--$flag $k: no such step (optional: $(optional_task_keys | paste -sd, | sed 's/,/, /g'))"
      fi
      TASK_ON[$k]=$value
    done
  done
  [[ $SKIP_OFFLINE_BINARIES -eq 1 ]] && TASK_ON[offline]=0
  return 0
}

# Prints the step list: number (optional steps), on / off, estimate, label,
# and the expected total.
print_step_plan() {
  local k n=0 mark est src total=0 all=0 label
  {
    echo
    echo "  Deploy steps (estimated time: 'last' = measured by the last deploy on this PC, '~' = rough estimate)"
    echo
    for k in $(task_keys); do
      est=$(task_estimate "$k")
      if [[ -n "${LAST_SECS[$k]:-}" ]]; then src="last"; else src="~"; fi
      label="$(task_field "$k" 4)"
      all=$(( all + est ))
      if is_optional_task "$k"; then
        n=$(( n + 1 ))
        if task_on "$k"; then mark="[x]"; total=$(( total + est ))
        elif [[ "${TASK_ON[$k]:-1}" == 1 ]]; then mark="[-]"   # on, but its parent is off
        else mark="[ ]"; fi
        printf '  %3s %s  %-74s %8s %s\n' "$n" "$mark" "$label" "$(fmt_duration "$est")" "$src"
      else
        total=$(( total + est ))
        printf '      %s  %-74s %8s %s\n' "[=]" "$label" "$(fmt_duration "$est")" "$src"
      fi
    done
    echo
    printf '  [=] always runs   [-] needs a deselected step\n'
    printf '  Selected: about %s (everything: about %s), plus your answers at the prompts.\n' \
      "$(fmt_duration "$total")" "$(fmt_duration "$all")"
    echo
  } >&2
}

# The interactive picker: toggle optional steps by number until Enter.
choose_steps() {
  local optional=() ans toks=() t
  mapfile -t optional < <(optional_task_keys)
  while true; do
    print_step_plan
    prompt_read ans "Toggle steps by number (e.g. '5 10'), 'all' / 'none', Enter = start, 'q' = quit: "
    case "$ans" in
      "") break ;;
      q|Q) abort "Cancelled at the step selection" ;;
      all|ALL|a) for t in "${optional[@]}"; do TASK_ON[$t]=1; done ;;
      none|NONE) for t in "${optional[@]}"; do TASK_ON[$t]=0; done ;;
      *)
        IFS=', ' read -r -a toks <<<"$ans"
        for t in "${toks[@]}"; do
          if [[ "$t" =~ ^[0-9]+$ ]] && (( t >= 1 && t <= ${#optional[@]} )); then
            local key="${optional[$(( t - 1 ))]}"
            if [[ "${TASK_ON[$key]:-1}" == 1 ]]; then TASK_ON[$key]=0; else TASK_ON[$key]=1; fi
          else
            log "Not a step number: '$t' (1-${#optional[@]})"
          fi
        done ;;
    esac
  done
}

# Before step 0: the picker (interactive), else the list as it will run. Then
# the deselected steps are logged loudly and kept in the state file.
select_steps() {
  load_timings
  apply_default_selection
  apply_skip_flags
  if [[ $ASSUME_YES -eq 0 && -t 0 ]]; then
    choose_steps
  else
    print_step_plan
  fi
  # The offline binaries' existing switch follows the selection.
  if [[ "${TASK_ON[offline]:-1}" == 1 ]]; then SKIP_OFFLINE_BINARIES=0; else SKIP_OFFLINE_BINARIES=1; fi
  local k skipped=()
  for k in $(optional_task_keys); do
    [[ "${TASK_ON[$k]:-1}" == 1 ]] || skipped+=("$k")
  done
  if [[ ${#skipped[@]} -gt 0 ]]; then
    log "################################################################"
    log "Deselected: $(IFS=' '; echo "${skipped[*]}")"
    log "################################################################"
    record_state SKIPPED_STEPS "$(IFS=,; echo "${skipped[*]}")"
  else
    log "All steps selected."
  fi
}

# ─── Steps ──

preflight_audit() {
  # 3b. npm audit fix — surface fixable vulnerabilities locally BEFORE we
  #     spend time on lint/test/build or touch the remote host. We run it on
  #     a known-clean tree (per step 3) so any diff that appears is purely
  #     from audit-fix. If it modifies package.json/package-lock.json, abort
  #     and recommend committing the fix as its own commit — keeping security
  #     bumps out of feature-deploy commits.
  log "Running 'npm audit fix' (local only)..."
  if ! npm audit fix; then
    log "npm audit fix exited non-zero (peer-dep conflict, or unfixable advisory)."
    confirm "Continue deploy anyway?" || abort "Cancelled at npm audit fix"
  fi
  if [[ -n "$(git status --porcelain -- package.json package-lock.json 2>/dev/null)" ]]; then
    log "WARNING: npm audit fix modified package.json and/or package-lock.json:"
    git diff --stat -- package.json package-lock.json >&2
    log "Recommended: STOP here, review the diff, run tests, commit as a separate"
    log "commit, then re-run the deploy. Bundling a security bump into a feature"
    log "deploy makes both harder to review and harder to revert."
    confirm "Continue deploy despite uncommitted audit-fix changes?" \
      || abort "Stopped after npm audit fix — review and commit the changes, then redeploy"
  else
    log "npm audit fix produced no changes."
  fi
}

preflight_typecheck() {
  log "Running 'npm run typecheck' (tsc --noEmit) — the build no longer type-checks..."
  npm run typecheck || abort "Type-check failed — fix type errors before deploying"
}

preflight_lint() {
  if ! npm run lint; then
    log "lint failed."
    confirm "Continue anyway?" || abort "Cancelled at lint"
  fi
}

preflight_test() {
  if ! npm test; then
    log "test failed."
    confirm "Continue anyway?" || abort "Cancelled at test"
  fi
}

preflight_build() {
  log "Running 'next build' to mirror what the prod Docker build will run..."
  rm -rf .next
  npm run build || abort "next build failed — fix before deploying"
}

step_0_preflight() {
  step 0 "Preflight (lint, test, build) — local only"

  # 1. Working directory must be the canonical repo, not a worktree.
  if [[ "$(pwd -P)" != "$LOCAL_REPO" ]]; then
    abort "Run from $LOCAL_REPO (current: $(pwd -P))"
  fi

  # 2. Branch must be master.
  local branch
  branch=$(git symbolic-ref --short HEAD 2>/dev/null || echo "")
  if [[ "$branch" != "master" ]]; then
    abort "Current branch is '$branch' — refusing to deploy non-master"
  fi

  # 3. Working tree must be clean.
  if [[ -n "$(git status --porcelain)" ]]; then
    git status --short >&2
    abort "Working tree has uncommitted changes — commit or stash first"
  fi

  # 3a. Prerequisites of this PC (a fresh clone, another PC): everything the
  #     steps below need locally — system packages, npm ci, engines, the
  #     Windows test VM, ssh — checked before minutes of lint/test/build.
  #     scripts/bootstrap-deploy.sh sets up what is missing.
  check_prerequisites

  # 3b. npm audit fix (deselectable: preflight_audit).
  optional_task audit preflight_audit

  # 4. SSH connectivity check (fail fast if keys aren't set up — saves the
  #    user from waiting through 60+ s of lint/test/build only to crash on ssh).
  log "Verifying ssh connectivity to $REMOTE_HOST ..."
  if ! ssh_remote 'echo ok' >/dev/null; then
    abort "Cannot reach $REMOTE_HOST via ssh (BatchMode is on — check ~/.ssh/config and key auth)"
  fi

  # 5. Read-only fetch with prune.
  log "git fetch origin --prune"
  git fetch origin --prune

  # 5a. Regenerate Prisma client. The generated client lives under
  #     src/generated/prisma (gitignored) and drifts from prisma/schema.prisma
  #     whenever someone edits the schema without re-running generate. A stale
  #     client surfaces as TS "property X does not exist on TournamentSelect"
  #     errors during the next build step — far enough downstream that the
  #     root cause isn't obvious. Cheap to always run (~1s), so we do.
  log "npx prisma generate (refresh client to match schema)"
  npx prisma generate >/dev/null || abort "prisma generate failed — fix schema before deploying"

  # 5b. Regenerate Next.js route types. tsconfig includes .next/types/**, and
  #     validator.ts in there references every route module that existed at the
  #     time of the LAST build — so after a route file is deleted, the stale
  #     validator makes 'tsc --noEmit' fail with TS2307 "Cannot find module
  #     .../route.js" even though the source tree is fine. 'next typegen'
  #     rebuilds those types from the current tree without a full build.
  log "npx next typegen (refresh .next route types to match source tree)"
  npx next typegen >/dev/null || abort "next typegen failed — routes may be malformed"

  # 5c. Type-check (NO override — must pass). `next build` no longer type-checks
  #     (next.config.ts sets typescript.ignoreBuildErrors so the prod Docker
  #     build doesn't OOM-thrash the small VPS on the tsc phase). This explicit
  #     'tsc --noEmit' is now the ONLY gate that catches type errors before they
  #     ship — so it is non-overridable, mirroring the build gate's old role. It
  #     runs here, after prisma generate, so the generated client is present.
  #     Deselectable in the step picker, with a loud log line — then nothing
  #     checks the types before the image ships.
  optional_task typecheck preflight_typecheck

  # 6. Lint (override allowed).
  optional_task lint preflight_lint

  # 7. Test (override allowed).
  optional_task test preflight_test

  # 8. Production build (no override — must pass). Deselectable: step 0a runs
  #    the same 'next build' inside Docker and fails the deploy the same way;
  #    this one only fails sooner and with readable output.
  optional_task build preflight_build

  # 9. Capture commit + diff against origin/master.
  DEPLOY_SHA=$(git rev-parse HEAD)
  record_state DEPLOY_SHA "$DEPLOY_SHA"
  local commit_count
  commit_count=$(git rev-list --count "origin/master..HEAD")
  log "Commits to deploy ($commit_count):"
  git log --oneline "origin/master..HEAD" >&2 || true

  if [[ $commit_count -eq 0 ]]; then
    log "Nothing to push — origin/master already at $DEPLOY_SHA. Continuing in case the prod host is behind."
  fi
}

step_0a_docker_preflight() {
  step "0a" "Local Docker build (this image ships to prod in step 6)"

  # This is not just a preflight anymore: the image built here is the exact
  # artifact that step 6 docker-saves, scps, and docker-loads on prod. Prod
  # never builds (see header). Besides removing load from the 4 GB box, this
  # also removes build drift — the bytes smoke-tested in step 0b are the
  # bytes that roll.
  #
  # Uses 'docker compose --profile prod build app' — same compose file,
  # same profile, same service the prod host runs with 'up -d --no-build'.
  # Cold build ~5–10 min, warm (layer-cached) build under a minute.
  if ! command -v docker >/dev/null 2>&1; then
    abort "Docker not installed locally. Install it (https://docs.docker.com/get-docker/) or run preflight from a host that has it — refusing to deploy unverified."
  fi
  if ! docker info >/dev/null 2>&1; then
    abort "Local docker daemon is not running. Start it (e.g. 'sudo systemctl start docker') and re-run."
  fi

  log "Building 'app' image locally via 'docker compose --profile $COMPOSE_PROFILE build app'..."
  log "  Cold build (no cache): ~5–10 min. Warm build: <1 min."
  if ! docker compose --profile "$COMPOSE_PROFILE" build "$APP_SERVICE"; then
    log "Local docker build FAILED. The same recipe runs on prod in step 6."
    log "  Fix the Dockerfile or build context, re-run preflight."
    log "  Common causes: missing file in COPY, npm ci peer-dep conflict (check .npmrc),"
    log "  Prisma generate failure, next build error inside the container."
    abort "Local docker build failed — prod would have failed the same way at step 6"
  fi
  log "Local docker build OK — Dockerfile recipe is valid for prod."

  # The image must not carry local secrets. An admin.yml at /app (the
  # server's cwd) makes every start of the prod container re-sync the
  # bootstrap admin's password to the developer's local one
  # (src/lib/bootstrap-admin.ts). .dockerignore keeps them out; this is the
  # check that it still does.
  local leaked
  leaked=$(docker run --rm --entrypoint sh "${IMAGE_NAME}:latest" -c \
    "find /app -path /app/node_modules -prune -o \\( -name admin.yml -o -name .env -o -name '.env.*' \\) -print") \
    || abort "Could not inspect ${IMAGE_NAME}:latest for local secret files"
  if [[ -n "$leaked" ]]; then
    log "Image contains local secret files:"
    echo "$leaked" | sed 's/^/    /' >&2
    abort "Local secrets in the image — check .dockerignore (admin.yml, .env*) and rebuild"
  fi
  log "Image carries no admin.yml / .env file."
}

step_0b_runtime_smoke() {
  step "0b" "Local container runtime smoke (boot, migrate, /api/health)"

  # Boots the image built in step 0a against an ephemeral postgres on a
  # disposable docker network. Catches container-runtime bugs that
  # 'docker build' cannot see: failing prisma migrate deploy SQL,
  # missing env vars that crash startup, /api/health regressions, etc.
  # ALWAYS tears down (success, failure, Ctrl-C).
  #
  # Synthetic env vars only — refuses to read the canonical clone's .env
  # so prod credentials (SMTP_PASS, real DATABASE_URL/AUTH_SECRET) cannot
  # leak into a local container that could accidentally talk to prod.
  #
  # Container/network names go through the SMOKE_* globals at top of the
  # script so the EXIT trap can tear them down on any failure path.
  # (Earlier RETURN-trap approach leaked: bash fires RETURN on EVERY
  # function return, and once step 0b returned, nounset blew up
  # referencing the now-out-of-scope locals during step 8.)
  local suffix
  suffix="preflight-$$"
  SMOKE_NET="sm-${suffix}-net"
  SMOKE_DB_NAME="sm-${suffix}-db"
  SMOKE_APP_NAME="sm-${suffix}-app"

  log "Creating ephemeral network $SMOKE_NET..."
  if ! docker network create "$SMOKE_NET" >/dev/null 2>&1; then
    abort "Failed to create docker network $SMOKE_NET"
  fi

  log "Starting ephemeral postgres ($SMOKE_DB_NAME)..."
  if ! docker run -d --name "$SMOKE_DB_NAME" --network "$SMOKE_NET" \
        -e POSTGRES_USER=preflight \
        -e POSTGRES_PASSWORD=preflight \
        -e POSTGRES_DB=preflight \
        postgres:16-alpine >/dev/null 2>&1; then
    abort "Failed to start postgres container"
  fi

  # Wait for postgres to be FULLY initialized — not just "accepting connections".
  # The postgres-alpine entrypoint goes through a transient state during initdb
  # where pg_isready returns 0 but the 'preflight' database doesn't exist yet;
  # postgres then shuts down and restarts to apply final config. A real
  # 'psql ... SELECT 1' against the named DB only succeeds once the entrypoint
  # has finished (db created, user provisioned, final server up).
  #
  # Don't re-check after the loop — 'break' already implies success. The
  # earlier re-check race was: loop sees transient pg_isready=0 (during init),
  # breaks, then the re-check fires right after the entrypoint shuts postgres
  # down for the restart → spurious abort.
  log "Waiting for postgres + preflight DB ready (cold init takes ~10-15s; max 60s)..."
  local pg_deadline=$(( $(date +%s) + 60 ))
  local pg_ready=0
  while [[ $(date +%s) -lt $pg_deadline ]]; do
    if docker exec "$SMOKE_DB_NAME" psql -U preflight -d preflight -c 'SELECT 1' >/dev/null 2>&1; then
      pg_ready=1
      break
    fi
    sleep 2
  done
  if [[ $pg_ready -ne 1 ]]; then
    log "Postgres did not pass 'SELECT 1' within 60s. Container logs:"
    docker logs --tail 80 "$SMOKE_DB_NAME" >&2 || true
    abort "Postgres did not become ready"
  fi

  log "Starting app container — 'prisma migrate deploy' runs during startup..."
  if ! docker run -d --name "$SMOKE_APP_NAME" --network "$SMOKE_NET" \
        -e DATABASE_URL="postgresql://preflight:preflight@${SMOKE_DB_NAME}:5432/preflight" \
        -e AUTH_SECRET="preflight-smoke-secret-not-real-32chars" \
        -e NEXTAUTH_URL="http://localhost:3000" \
        -e NODE_ENV=production \
        "${IMAGE_NAME}:latest" >/dev/null 2>&1; then
    abort "Failed to start app container — is ${IMAGE_NAME}:latest present? (step 0a should build it)"
  fi

  # Poll /api/health from inside the container — same probe the prod
  # healthcheck uses (docker-compose.yml app.healthcheck lines 102–107).
  log "Polling /api/health (timeout 90s — migrations apply during this window)..."
  local app_deadline=$(( $(date +%s) + 90 ))
  local ok=0
  while [[ $(date +%s) -lt $app_deadline ]]; do
    # Bail early if the container died (most often: prisma migrate deploy failed).
    if [[ "$(docker inspect -f '{{.State.Status}}' "$SMOKE_APP_NAME" 2>/dev/null)" != "running" ]]; then
      log "App container exited unexpectedly. Logs:"
      docker logs --tail 120 "$SMOKE_APP_NAME" >&2 || true
      abort "App container exited during smoke — common cause: failing migration or missing env"
    fi
    if docker exec "$SMOKE_APP_NAME" node -e "fetch('http://localhost:3000/api/health').then(r=>{process.exit(r.ok?0:1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 3
  done

  if [[ $ok -ne 1 ]]; then
    log "App did not pass /api/health within 90s. Logs:"
    docker logs --tail 120 "$SMOKE_APP_NAME" >&2 || true
    abort "Local runtime smoke failed — /api/health never responded ok"
  fi
  log "Runtime smoke OK — container boots, migrations apply, /api/health responds."

  # Explicit success-path teardown — clean up now, and zero out the globals
  # so the EXIT trap doesn't try to remove already-removed containers (which
  # would be harmless but adds noise on already-clean exits).
  docker rm -f "$SMOKE_APP_NAME" "$SMOKE_DB_NAME" >/dev/null 2>&1 || true
  docker network rm "$SMOKE_NET" >/dev/null 2>&1 || true
  SMOKE_APP_NAME=""
  SMOKE_DB_NAME=""
  SMOKE_NET=""
}

# Minutes and seconds since <start> ($SECONDS), for the time a step adds.
elapsed_since() {
  local s=$(( SECONDS - $1 ))
  printf '%dm %02ds' $(( s / 60 )) $(( s % 60 ))
}

smoke_linux_binary() {
  log "Smoke: Linux binary, network cut (./e2e/run.sh --driver binary --no-build) ..."
  ./e2e/run.sh --driver binary --no-build \
    || abort "Linux binary smoke failed — nothing has been pushed or shipped"
}

smoke_windows_binary() {
  log "Smoke: Windows binary in the test VM, network cut (--target win-x64) ..."
  ./e2e/run.sh --driver binary --target win-x64 --no-build \
    || abort "Windows binary smoke failed — nothing has been pushed or shipped"
}

step_0c_offline_binaries() {
  step "0c" "Offline binaries: build, smoke (no network), release files"

  if [[ $SKIP_OFFLINE_BINARIES -eq 1 ]]; then
    log "--skip-offline-binaries: no binary build, smoke or upload. The downloads on the"
    log "  server stay exactly as they are (/download keeps showing the release there)."
    return 0
  fi
  local started=$SECONDS

  # Same commit as the image (step 0a built from this tree). Step 0 required
  # a clean tree; only an accepted 'npm audit fix' can have changed it since,
  # and the binaries would then carry "-dirty" in their version and file
  # names. A release comes from one commit: refuse here, before the build.
  if [[ -n "$(git status --porcelain)" ]]; then
    git status --short >&2
    abort "The tree changed since step 0 (npm audit fix?) — the binaries would not come from $DEPLOY_SHA. Commit the change and redeploy, or deploy with --skip-offline-binaries (the server keeps its current release)."
  fi

  # Decide the Windows smoke BEFORE the long build, so a missing VM fails fast.
  local smoke_windows=1
  if ! task_on windows-smoke; then
    smoke_windows=0
    log "################################################################"
    log "WARNING: Windows binary smoke deselected: the Windows binary ships"
    log "WARNING: WITHOUT a smoke test."
    log "################################################################"
  elif ! windows_vm_ready; then
    if [[ $SKIP_WINDOWS_SMOKE -eq 1 ]]; then
      smoke_windows=0
      log "################################################################"
      log "WARNING: the Windows test VM is not ready (see above)."
      log "WARNING: the Windows binary ships WITHOUT a smoke test (--skip-windows-smoke)."
      log "################################################################"
    else
      abort "The Windows test VM is not ready (see above) — refusing to ship an unsmoked Windows binary. Set it up: $BOOTSTRAP (builds it, ~25 min; or --adopt-vm <dir>). Or pass --skip-windows-smoke (or deselect 'windows-smoke') to ship it anyway, or --skip-offline-binaries to leave the downloads as they are."
    fi
  elif [[ $SKIP_WINDOWS_SMOKE -eq 1 ]]; then
    log "--skip-windows-smoke ignored: the test VM is ready, so the Windows binary is smoke-tested."
  fi

  # Signing: decided (and its key pair checked) BEFORE the long build too.
  decide_signing

  log "Building both binaries from $DEPLOY_SHA (node scripts/build-offline.mjs) ..."
  case "$SIGNING" in
    default)
      OPENPAIRING_SIGN_COMMAND="$SIGN_SCRIPT" node scripts/build-offline.mjs \
        || abort "Offline binary build failed — nothing has been pushed" ;;
    operator)
      node scripts/build-offline.mjs || abort "Offline binary build failed — nothing has been pushed" ;;
    none)
      env -u OPENPAIRING_SIGN_COMMAND -u OPENPAIRING_SIGN_TRUSTED node scripts/build-offline.mjs \
        || abort "Offline binary build failed — nothing has been pushed" ;;
  esac

  # The smoke runs exactly the signed files: verified (and unchanged) first.
  verify_signed_binaries

  if task_on linux-smoke; then
    timed linux-smoke smoke_linux_binary
  else
    log "WARNING: Linux binary smoke deselected: the Linux binary ships WITHOUT a smoke test."
  fi
  if [[ $smoke_windows -eq 1 ]]; then
    timed windows-smoke smoke_windows_binary
  fi

  # Inside dist-offline/ (one file system with the binaries: hard links, no
  # 300 MB copy — and never /tmp, often a RAM disk). The tarball excludes it.
  OFFLINE_RELEASE_DIR="$(mktemp -d "$PWD/dist-offline/.release-XXXXXX")"
  npx tsx scripts/offline/release-manifest.ts dist-offline "$OFFLINE_RELEASE_DIR" \
    || abort "No release from dist-offline/ (see above) — nothing has been pushed"
  local commit
  commit=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).commit)' "$OFFLINE_RELEASE_DIR/manifest.json")
  OFFLINE_RELEASE_VERSION=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version)' "$OFFLINE_RELEASE_DIR/manifest.json")
  if [[ "$commit" != "$DEPLOY_SHA" ]]; then
    abort "The binaries are from $commit, the image from $DEPLOY_SHA — refusing to ship a mismatched release"
  fi
  record_state OFFLINE_RELEASE_VERSION "$OFFLINE_RELEASE_VERSION"
  log "Offline release $OFFLINE_RELEASE_VERSION ready (step 0c took $(elapsed_since "$started"))."
}

step_1_push() {
  step 1 "Push origin/master (off-host code backup)"
  if [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/master 2>/dev/null || echo none)" ]]; then
    log "origin/master is already at HEAD — nothing to push."
    return 0
  fi
  confirm "git push origin master?" || abort "Cancelled at push"
  if [[ $DRY_RUN -eq 1 ]]; then
    log "[dry-run] git push origin master"
    return 0
  fi
  git push origin master
}

step_2_capture_state() {
  step 2 "Capture pre-deploy state on prod"

  # Connectivity already validated in step 0; surface ssh errors directly here
  # rather than swallowing them with `2>/dev/null || echo ""`.
  PREV_REMOTE_SHA=$(remote_read "dry-run-previous-sha" "cd '$REMOTE_PATH' && git rev-parse HEAD")
  PREV_REMOTE_SHA="${PREV_REMOTE_SHA//$'\r'/}"
  if [[ -z "$PREV_REMOTE_SHA" ]]; then
    abort "Empty git HEAD on prod — repo may be in a detached or broken state"
  fi
  log "Prod is currently at $PREV_REMOTE_SHA"

  if [[ "$PREV_REMOTE_SHA" == "$DEPLOY_SHA" ]]; then
    abort "Prod is already at $DEPLOY_SHA — nothing to deploy. (If you're recovering from a partial deploy, reset the prod git tree manually before re-running.)"
  fi

  # Warn if prod has uncommitted local edits — tar extract would silently
  # overwrite them. This is rare but happens when someone vi'd a config file.
  local remote_dirty
  remote_dirty=$(remote_read "" "cd '$REMOTE_PATH' && git status --porcelain")
  if [[ -n "$remote_dirty" ]]; then
    log "WARNING: prod working tree has local modifications:"
    echo "$remote_dirty" | sed 's/^/    /' >&2
    confirm "Discard prod-side changes by extracting over them?" --always-prompt \
      || abort "Cancelled at prod dirty-tree check"
  fi

  # `docker images -q` returns the image ID (or empty) and exits 0 in both
  # cases — no need to suppress stderr.
  PREV_IMAGE_ID=$(remote_read "dry-run-image-id" "docker images -q '$IMAGE_NAME:latest'")
  PREV_IMAGE_ID="${PREV_IMAGE_ID//$'\r'/}"
  if [[ -n "$PREV_IMAGE_ID" ]]; then
    log "Current prod image: $PREV_IMAGE_ID"
  else
    log "WARN: no prior $IMAGE_NAME:latest image found. Code-only rollback will not be available."
  fi

  record_state PREV_REMOTE_SHA "$PREV_REMOTE_SHA"
  record_state PREV_IMAGE_ID   "$PREV_IMAGE_ID"
}

step_2a_resource_check() {
  step "2a" "Prod resource check (RAM / CPU / disk)"

  # NOTE: GNU coreutils >= 9.x rejects `-P` together with `--output=` as
  # "mutually exclusive". Use `--output=` alone — it implies POSIX-stable
  # column ordering for the columns we ask for. The `tail -n+2` skips the
  # header line that `--output=` always emits.
  #
  # If a path doesn't exist as its own mount (e.g. /var/lib/docker on a
  # single-partition box), df reports the parent mount's avail — which is
  # what we want. The `|| df ... /` fallback covers the rare case where the
  # path doesn't exist at all.
  local lines
  lines=$(FEEDS_SCRIPT=1 remote_read $'99999999\n99999999\n4000\n4000\n0.1\n2' "bash -s" <<'REMOTE_EOF'
set -u
df --output=avail / 2>/dev/null | tail -n+2
df --output=avail /var/lib/docker 2>/dev/null | tail -n+2 || df --output=avail / 2>/dev/null | tail -n+2
awk '/MemAvailable/ {printf "%.0f\n", $2/1024; exit}' /proc/meminfo
awk '/MemTotal/    {printf "%.0f\n", $2/1024; exit}' /proc/meminfo
awk '{print $1; exit}' /proc/loadavg
nproc
REMOTE_EOF
  )

  local disk_root_kb="" disk_docker_kb="" mem_avail_mb="" mem_total_mb="" load_1m="" ncpu=""
  # Reads must be non-fatal: if the heredoc emitted fewer than 6 lines (e.g.
  # because a remote command failed silently), `read`'s EOF return code would
  # otherwise trigger `set -e` here and skip our explicit abort below.
  {
    read -r disk_root_kb || true
    read -r disk_docker_kb || true
    read -r mem_avail_mb || true
    read -r mem_total_mb || true
    read -r load_1m || true
    read -r ncpu || true
  } <<<"$lines"

  if [[ -z "$disk_root_kb" || -z "$disk_docker_kb" || -z "$mem_avail_mb" || -z "$mem_total_mb" || -z "$load_1m" || -z "$ncpu" ]]; then
    log "Resource probe returned incomplete data:"
    log "  disk_root_kb='$disk_root_kb' disk_docker_kb='$disk_docker_kb' mem_avail_mb='$mem_avail_mb' mem_total_mb='$mem_total_mb' load_1m='$load_1m' ncpu='$ncpu'"
    log "  Raw output from prod:"
    echo "$lines" | sed 's/^/    /' >&2
    abort "Could not parse all resource info from prod"
  fi

  local disk_root_gb disk_docker_gb load_per_cpu
  disk_root_gb=$(awk -v kb="$disk_root_kb" 'BEGIN{printf "%.1f", kb/1024/1024}')
  disk_docker_gb=$(awk -v kb="$disk_docker_kb" 'BEGIN{printf "%.1f", kb/1024/1024}')
  load_per_cpu=$(awk -v l="$load_1m" -v n="$ncpu" 'BEGIN{printf "%.2f", l/n}')

  log "  / free:           ${disk_root_gb} GB"
  log "  /var/lib/docker:  ${disk_docker_gb} GB"
  log "  MemAvailable:     ${mem_avail_mb} MB / ${mem_total_mb} MB total"
  log "  Load (1m / cpus): ${load_1m} / ${ncpu}  (per-cpu ${load_per_cpu})"

  # Informational — running container memory pressure + backups volume size
  log "  Live container stats (5s window):"
  ssh_remote "docker stats --no-stream --format 'table {{.Name}}\\t{{.CPUPerc}}\\t{{.MemUsage}}' 2>/dev/null | head -10" >&2 || true
  log "  db_backups volume size:"
  ssh_remote "du -sh /var/lib/docker/volumes/swiss-manager_db_backups/_data 2>/dev/null || du -sh /var/lib/docker/volumes/*db_backup*/_data 2>/dev/null" >&2 || true

  local errors=()
  local warnings=()

  # Hard aborts
  if awk -v g="$disk_root_gb" -v t="$DISK_ROOT_ABORT_GB" 'BEGIN{exit !(g<t)}'; then
    errors+=("/ has only ${disk_root_gb} GB free (< ${DISK_ROOT_ABORT_GB} GB hard limit). Reclaim with 'journalctl --vacuum-time=2d' or 'apt clean'.")
  fi
  if awk -v g="$disk_docker_gb" -v t="$DISK_DOCKER_ABORT_GB" 'BEGIN{exit !(g<t)}'; then
    errors+=("/var/lib/docker has only ${disk_docker_gb} GB free (< ${DISK_DOCKER_ABORT_GB} GB hard limit). Reclaim with 'docker system prune -af --volumes'.")
  fi
  if awk -v m="$mem_avail_mb" -v t="$MEM_AVAIL_ABORT_MB" 'BEGIN{exit !(m<t)}'; then
    errors+=("MemAvailable ${mem_avail_mb} MB (< ${MEM_AVAIL_ABORT_MB} MB hard limit). Not enough headroom to docker-load the image and roll the container. Free memory before deploying.")
  fi

  if [[ ${#errors[@]} -gt 0 ]]; then
    for e in "${errors[@]}"; do log "ERROR: $e"; done
    abort "Resource hard limits violated; cannot deploy safely"
  fi

  # Soft warns
  if awk -v g="$disk_root_gb" -v t="$DISK_ROOT_WARN_GB" 'BEGIN{exit !(g<t)}'; then
    warnings+=("/ has ${disk_root_gb} GB free (< ${DISK_ROOT_WARN_GB} GB recommended).")
  fi
  if awk -v g="$disk_docker_gb" -v t="$DISK_DOCKER_WARN_GB" 'BEGIN{exit !(g<t)}'; then
    warnings+=("/var/lib/docker has ${disk_docker_gb} GB free (< ${DISK_DOCKER_WARN_GB} GB recommended).")
  fi
  if awk -v m="$mem_avail_mb" -v t="$MEM_AVAIL_WARN_MB" 'BEGIN{exit !(m<t)}'; then
    warnings+=("MemAvailable ${mem_avail_mb} MB (< ${MEM_AVAIL_WARN_MB} MB recommended).")
  fi
  if awk -v p="$load_per_cpu" -v t="$LOAD_PER_CPU_WARN" 'BEGIN{exit !(p>t)}'; then
    warnings+=("Per-cpu load ${load_per_cpu} (> ${LOAD_PER_CPU_WARN}). Build will be slow.")
  fi

  if [[ ${#warnings[@]} -gt 0 ]]; then
    log "Resource warnings:"
    for w in "${warnings[@]}"; do log "  WARN: $w"; done
    confirm "Continue despite warnings?" || abort "Cancelled at resource check"
  fi

  record_state PROD_DISK_ROOT_GB    "$disk_root_gb"
  record_state PROD_DISK_DOCKER_GB  "$disk_docker_gb"
  record_state PROD_MEM_AVAIL_MB    "$mem_avail_mb"
  record_state PROD_LOAD_1M         "$load_1m"
}

step_3_backup() {
  step 3 "DB backup on prod"

  log "About to invoke '/usr/local/bin/db-backup.sh' inside the $DB_BACKUP_SERVICE container."
  log "This appends a fresh dump to the db_backups volume (subject to its 30-day retention)."
  confirm "Proceed with backup?" || abort "Cancelled at backup"

  log "Running backup..."
  remote_compose "exec -T $DB_BACKUP_SERVICE /usr/local/bin/db-backup.sh"

  # Pick the most recent dump in /backups/ inside the db-backup container.
  # `head -n1` may close the pipe before `ls` has finished writing — that's
  # fine here, we only need the first line; suppress SIGPIPE-induced ls failure
  # by checking BACKUP_PATH below instead of relying on pipe exit code.
  local backup_path
  if [[ $DRY_RUN -eq 1 ]]; then
    remote_compose "exec -T $DB_BACKUP_SERVICE sh -c 'ls -t /backups/openpairing2_*.sql.gz 2>/dev/null | head -n1'"
    backup_path="/backups/openpairing2_dry-run.sql.gz"
  else
    backup_path=$(remote_compose "exec -T $DB_BACKUP_SERVICE sh -c 'ls -t /backups/openpairing2_*.sql.gz 2>/dev/null | head -n1'")
  fi
  backup_path="${backup_path//$'\r'/}"
  BACKUP_FILE="${backup_path##*/}"   # bash basename
  if [[ -z "$BACKUP_FILE" ]]; then
    abort "Could not locate the new backup file in /backups/ on prod"
  fi

  if ! remote_compose "exec -T $DB_BACKUP_SERVICE test -s /backups/$BACKUP_FILE"; then
    abort "Backup file /backups/$BACKUP_FILE is empty or missing"
  fi
  local size
  size=$(remote_compose "exec -T $DB_BACKUP_SERVICE du -h /backups/$BACKUP_FILE" | awk '{print $1}')
  log "Backup OK: /backups/$BACKUP_FILE ($size)"

  record_state BACKUP_FILE "$BACKUP_FILE"
}

step_4_transfer() {
  step 4 "Code transfer (tarball + scp + extract)"

  mkdir -p "$DEPLOY_WORK_DIR"
  TARBALL="$DEPLOY_WORK_DIR/openpairing2-deploy-${DEPLOY_SHA:0:12}.tar.gz"
  log "Building tarball at $TARBALL ..."
  ( cd "$LOCAL_REPO" && tar czf "$TARBALL" \
      --exclude='./node_modules' \
      --exclude='./.next' \
      --exclude='./out' \
      --exclude='./build' \
      --exclude='./coverage' \
      --exclude='./.claude/worktrees' \
      --exclude='./.claude/scheduled_tasks.lock' \
      --exclude='./.env' \
      --exclude='./.env.*' \
      --exclude='./admin.yml' \
      --exclude='./backups' \
      --exclude='./screenshots' \
      --exclude='./storage' \
      --exclude='./.git.tar.gz' \
      --exclude='./test-results' \
      --exclude='./playwright-report' \
      --exclude='./dist-offline' \
      --exclude='./.next-offline' \
      --exclude='./offline-data' \
      --exclude='./downloads' \
      . )
  local size
  size=$(du -h "$TARBALL" | awk '{print $1}')
  log "Tarball: $TARBALL ($size)"
  confirm "scp tarball to $REMOTE_HOST:/tmp/?" || abort "Cancelled at transfer"

  scp_remote "$TARBALL" "$REMOTE_HOST:/tmp/"

  log "Backing up prod .env defensively (.env.deploy-backup)..."
  # The trailing `|| true` covers the "no .env yet" case without aborting.
  ssh_remote "test -f '$REMOTE_PATH/.env' && cp '$REMOTE_PATH/.env' '$REMOTE_PATH/.env.deploy-backup' || true"

  log "Extracting on prod (no --delete; .env preserved by tarball excludes)..."
  ssh_remote "tar xzf '/tmp/$(basename "$TARBALL")' -C '$REMOTE_PATH'"

  # `git reset --hard HEAD` repairs anything tar missed (interrupted scp,
  # transient FS hiccup, etc.) by re-checking out from the just-extracted
  # objects. Then `git clean -fd` removes untracked files that lingered
  # from the previous commit (e.g. files renamed/removed in DEPLOY_SHA);
  # gitignored files (.env, .next, node_modules, bin/bbpPairings) are kept.
  log "Repairing working tree to match HEAD ..."
  ssh_remote "cd '$REMOTE_PATH' && git reset --hard HEAD"
  log "Cleaning untracked files on prod (gitignored files like .env are kept)..."
  ssh_remote "cd '$REMOTE_PATH' && git clean -fd"
  # The offline downloads' directory (gitignored, so git clean keeps it):
  # created here, before step 6 rolls the stack, so Docker never creates the
  # bind-mount source of Caddy / the app itself. Empty until step 7a ships a
  # release — /download then says "not available yet", /downloads/* is 404.
  ssh_remote "mkdir -p '$REMOTE_PATH/downloads'"

  local remote_sha
  remote_sha=$(remote_read "$DEPLOY_SHA" "cd '$REMOTE_PATH' && git rev-parse HEAD")
  remote_sha="${remote_sha//$'\r'/}"
  if [[ "$remote_sha" != "$DEPLOY_SHA" ]]; then
    abort "Post-transfer prod HEAD is $remote_sha, expected $DEPLOY_SHA"
  fi
  log "Prod git HEAD now $remote_sha — matches local"

  # Cross-check working tree is clean now that .git matches DEPLOY_SHA. Any
  # remaining diff means the tar didn't fully overwrite the working tree
  # (rare, but worth knowing about — compose reads its config from these
  # files when we roll in step 6).
  local post_dirty
  post_dirty=$(remote_read "" "cd '$REMOTE_PATH' && git status --porcelain")
  if [[ -n "$post_dirty" ]]; then
    log "WARNING: prod working tree differs from $DEPLOY_SHA after extract:"
    echo "$post_dirty" | sed 's/^/    /' >&2
    confirm "Continue anyway? (build will use the extracted files as-is)" \
      || abort "Cancelled at post-extract diff check"
  fi

  log "Cleaning up tarball..."
  ssh_remote "rm -f '/tmp/$(basename "$TARBALL")'"
  rm -f "$TARBALL"
  TARBALL=""
}

step_5_tag_image() {
  step 5 "Tag current image for rollback"

  if [[ -z "$PREV_IMAGE_ID" ]]; then
    log "No previous image — skipping tag. Code-only rollback unavailable."
    return 0
  fi
  ROLLBACK_TAG="${IMAGE_NAME}:rollback-$(date +%Y%m%d-%H%M%S)-${PREV_REMOTE_SHA:0:8}"
  confirm "Tag the current image $PREV_IMAGE_ID as $ROLLBACK_TAG ?" \
    || abort "Cancelled at image tag"
  log "Tagging $PREV_IMAGE_ID as $ROLLBACK_TAG ..."
  ssh_remote "docker tag '$PREV_IMAGE_ID' '$ROLLBACK_TAG'"
  # Verify the tag actually landed (paranoia: if rollback later expects this,
  # we want to know now if it didn't).
  if ! ssh_remote "docker image inspect '$ROLLBACK_TAG' >/dev/null 2>&1"; then
    abort "docker tag claimed success but $ROLLBACK_TAG is not present"
  fi
  record_state ROLLBACK_TAG "$ROLLBACK_TAG"
}

step_6_ship_image_and_roll() {
  step 6 "Ship image (docker save → scp → docker load) and roll the app"

  # NO BUILD ON PROD. The image was built in step 0a and smoke-tested in
  # step 0b. 'docker build' runs outside any compose memory limit, and a
  # Next.js build needs more RAM than the 4 GB prod box (which also serves
  # live traffic + a second project) can spare — the 2026-07-27 deploy
  # swap-thrashed the host until sshd stopped answering. Prod's share of
  # this step is scp + gunzip + layer extraction, all disk-bound.

  local local_image_id
  local_image_id=$(docker images -q "$IMAGE_NAME:latest")
  if [[ -z "$local_image_id" ]]; then
    abort "No local $IMAGE_NAME:latest image found — step 0a should have built it"
  fi

  # Arch guard: a docker-load of the wrong architecture only fails at
  # container start, after the old container is already being replaced.
  local local_arch remote_arch
  local_arch=$(docker image inspect -f '{{.Architecture}}' "$IMAGE_NAME:latest")
  remote_arch=$(remote_read "$local_arch" "docker version -f '{{.Server.Arch}}'")
  remote_arch="${remote_arch//$'\r'/}"
  if [[ "$local_arch" != "$remote_arch" ]]; then
    abort "Local image arch '$local_arch' != prod docker arch '$remote_arch' — rebuild with 'docker compose build --builder default --pull' targeting linux/$remote_arch"
  fi

  mkdir -p "$DEPLOY_WORK_DIR"
  IMAGE_ARCHIVE="$DEPLOY_WORK_DIR/openpairing2-image-${DEPLOY_SHA:0:12}.tar.gz"
  local gzip_cmd="gzip"
  command -v pigz >/dev/null 2>&1 && gzip_cmd="pigz"
  log "Exporting $IMAGE_NAME:latest ($local_image_id) via 'docker save | $gzip_cmd' ..."
  if [[ $DRY_RUN -eq 1 ]]; then
    log "[dry-run] docker save $IMAGE_NAME:latest | $gzip_cmd > $IMAGE_ARCHIVE (skipped: nothing is transferred)"
    : > "$IMAGE_ARCHIVE"
  else
    docker save "$IMAGE_NAME:latest" | "$gzip_cmd" > "$IMAGE_ARCHIVE"
  fi
  local size
  size=$(du -h "$IMAGE_ARCHIVE" | awk '{print $1}')
  log "Image archive: $IMAGE_ARCHIVE ($size)"

  confirm "scp image archive ($size) to $REMOTE_HOST:/tmp/ and docker load it?" || abort "Cancelled before image transfer"
  scp_remote "$IMAGE_ARCHIVE" "$REMOTE_HOST:/tmp/"

  # 'docker load' auto-detects gzip — no explicit unzip step on the remote.
  log "Loading image on prod (docker load) ..."
  if ! ssh_remote "docker load -i '/tmp/$(basename "$IMAGE_ARCHIVE")'"; then
    ssh_remote "rm -f '/tmp/$(basename "$IMAGE_ARCHIVE")'" || true
    log "docker load failed. The previous container is still running unchanged."
    if [[ -n "${ROLLBACK_TAG:-}" ]]; then
      log "Rollback tag $ROLLBACK_TAG is preserved — re-run '$0 --rollback' if you need to be sure."
    fi
    abort "docker load failed"
  fi
  ssh_remote "rm -f '/tmp/$(basename "$IMAGE_ARCHIVE")'"
  rm -f "$IMAGE_ARCHIVE"
  IMAGE_ARCHIVE=""

  # The load must have replaced :latest with the exact image that passed the
  # local 0a build + 0b smoke — anything else means tag drift on one side.
  # Compare RootFS layer digests, NOT image IDs: a containerd-image-store
  # daemon (driver-type io.containerd.snapshotter.v1) reports the manifest
  # digest as the ID while a legacy overlay2 daemon derives it from the
  # config JSON — same bytes, different IDs. Comparing IDs false-aborted
  # the 2026-07-27 deploy here after a perfectly good load.
  local local_layers remote_layers
  local_layers=$(docker image inspect -f '{{json .RootFS.Layers}}' "$IMAGE_NAME:latest")
  remote_layers=$(remote_read "$local_layers" "docker image inspect -f '{{json .RootFS.Layers}}' '$IMAGE_NAME:latest'")
  remote_layers="${remote_layers//$'\r'/}"
  if [[ "$remote_layers" != "$local_layers" ]]; then
    abort "Prod $IMAGE_NAME:latest layer digests differ from the local image after load — tag drift on one side"
  fi
  log "Prod $IMAGE_NAME:latest layer digests match the locally verified image."

  confirm "Roll the stack (docker compose up -d --no-build, all prod services)? Migrations run on app container start." || abort "Cancelled before roll"
  # --no-build: the app service has a 'build:' section; without the flag a
  # missing/mistagged image would silently trigger the on-prod build this
  # whole step exists to avoid.
  #
  # No service name: roll ALL prod-profile services, not just $APP_SERVICE.
  # Compose diffs each service's config hash and recreates only the ones
  # whose compose config / env actually changed — the app rolls exactly as
  # before, and unchanged siblings (db, caddy, …) are left untouched.
  # Docker injects env at container-CREATION time, so an app-only roll left
  # sibling services running with stale env twice: the BACKUP_MISSING
  # heartbeat alert, and the 2026-08-26 disk-full recurrence (db-backup
  # still on RETENTION=30 / no BACKUP_EXCLUDE_TABLE_DATA eleven days after
  # the fix was deployed to disk).
  # Caveat: a compose-config change to `db` will restart Postgres here —
  # that is intended (the change should apply), but expect a short outage.
  remote_compose "up -d --no-build"

  if ! wait_for_health; then
    log "Container did not reach healthy state."
    if confirm "Rollback now (code-only)?" --always-prompt; then
      rollback_code_only
      exit 1
    fi
    abort "Healthcheck timeout; rollback declined"
  fi
}

step_7_health_and_smoke() {
  step 7 "Health checks + smoke prompt"

  if ! check_health_internal; then
    log "Internal health check failed."
    if confirm "Rollback now (code-only)?" --always-prompt; then
      rollback_code_only
      exit 1
    fi
    abort "Internal /api/health failed; rollback declined"
  fi
  log "Internal /api/health OK"

  if ! check_health_external; then
    log "External health check failed (could be DNS/Cloudflare/Caddy, not just the app)."
    confirm "Continue anyway? (the app may still be reachable directly)" --always-prompt || {
      if confirm "Rollback now (code-only)?" --always-prompt; then
        rollback_code_only
        exit 1
      fi
      abort "External health failed; rollback declined"
    }
  else
    log "External $EXTERNAL_HEALTH_URL OK"
  fi

  cat >&2 <<'CHECKLIST'

────────────────────────────────────────────────────────────────
  MANUAL SMOKE TEST — do these in your browser:
    1. Log in (admin or arbiter account).
    2. Open one in-progress tournament.
    3. Render the pairings page.
    4. Verify the new feature flags / settings if relevant.
    5. (Optional) Generate the next round if the tournament allows.
────────────────────────────────────────────────────────────────

Choose:
  [c]ontinue    deploy succeeded
  [r]ollback    code-only rollback (DB stays on new schema)
  [a]bort       leave new code running, exit script

CHECKLIST
  local choice=""
  if [[ $ASSUME_YES -eq 1 ]]; then
    # `--yes` means the operator opted into non-interactive defaults.
    # Treat that as [c]ontinue — health checks already passed by the time
    # we get here; the manual smoke is operator-discretion follow-up. If
    # something looks wrong after the fact, `--rollback` is available.
    log "AUTO-YES: smoke checklist (treating as [c]ontinue)."
    choice="c"
  else
    prompt_read choice "Choice: "
  fi
  case "$choice" in
    c|C)
      record_state DEPLOY_RESULT success
      log "Deploy successful: $DEPLOY_SHA"
      ;;
    r|R)
      rollback_code_only
      if confirm "Also restore DB from $BACKUP_FILE? (DESTRUCTIVE)" --always-prompt; then
        rollback_code_and_db
      fi
      exit 0
      ;;
    a|A)
      log "Aborted at smoke prompt — new code is running. Use '$0 --rollback' if needed."
      exit 0
      ;;
    *)
      log "Unrecognized choice; treating as abort. New code is running. Use '$0 --rollback' if needed."
      exit 0
      ;;
  esac
}

step_7a_ship_offline_binaries() {
  step "7a" "Offline downloads → $REMOTE_HOST:$REMOTE_PATH/downloads/ (atomic switch)"

  if [[ $SKIP_OFFLINE_BINARIES -eq 1 ]]; then
    log "--skip-offline-binaries: the downloads on the server are left untouched."
    return 0
  fi
  if [[ -z "$OFFLINE_RELEASE_DIR" || ! -f "$OFFLINE_RELEASE_DIR/manifest.json" ]]; then
    abort "No offline release from step 0c"
  fi
  local started=$SECONDS
  local downloads="$REMOTE_PATH/downloads"
  local remote_script="$SCRIPT_DIR/offline/downloads-remote.sh"
  local release
  release="${OFFLINE_RELEASE_VERSION}-$(date -u +%Y%m%dT%H%M%SZ)"
  local files=()
  mapfile -t files < <(find "$OFFLINE_RELEASE_DIR" -maxdepth 1 -type f | LC_ALL=C sort)
  # SHA256SUMS covers the binaries and a signed release's .sig and
  # certificate (the server refuses a file it does not list); the server also
  # checks these two against the hashes taken here, so nothing of the release
  # can arrive damaged.
  local manifest_sha sums_sha
  manifest_sha=$(sha256sum "$OFFLINE_RELEASE_DIR/manifest.json" | cut -d' ' -f1)
  sums_sha=$(sha256sum "$OFFLINE_RELEASE_DIR/SHA256SUMS" | cut -d' ' -f1)
  local bytes
  bytes=$(du -bc "${files[@]}" | tail -n1 | cut -f1)
  log "Release $release: ${#files[@]} files, $(( bytes / 1000000 )) MB."
  log "  Upload to $downloads/.new-$release/, check its SHA256SUMS, switch 'current',"
  log "  then remove the previous release (only the current one is kept)."
  if ! confirm "Upload the offline binaries and switch the downloads?"; then
    log "Skipped: the downloads on the server are unchanged."
    return 0
  fi

  # Free-space check + stale uploads removed + upload directory created.
  if ! FEEDS_SCRIPT=1 ssh_remote "bash -s -- prepare '$downloads' '$release' $bytes $DOWNLOADS_RESERVE_BYTES" \
      < "$remote_script" >/dev/null; then
    abort "Offline downloads not shipped (see above) — the site is deployed, the previous release stays served"
  fi
  if ! scp_remote "${files[@]}" "$REMOTE_HOST:$downloads/.new-$release/"; then
    FEEDS_SCRIPT=1 ssh_remote "bash -s -- discard '$downloads' '$release'" < "$remote_script" || true
    abort "Upload of the offline binaries failed — the site is deployed, the previous release stays served"
  fi
  if ! FEEDS_SCRIPT=1 ssh_remote "bash -s -- commit '$downloads' '$release' $manifest_sha $sums_sha" < "$remote_script" >&2; then
    FEEDS_SCRIPT=1 ssh_remote "bash -s -- discard '$downloads' '$release'" < "$remote_script" || true
    abort "The upload did not pass its check on the server — not switched; the previous release stays served"
  fi
  if [[ $DRY_RUN -eq 1 ]]; then
    log "[dry-run] would switch the downloads to $release (step 7a took $(elapsed_since "$started"))."
    return 0
  fi
  record_state OFFLINE_RELEASE "$release"
  log "Downloads switched to $release (step 7a took $(elapsed_since "$started"))."
  log "  Served at ${EXTERNAL_HEALTH_URL%/api/health}/downloads/ — the page: ${EXTERNAL_HEALTH_URL%/api/health}/download"
}

step_8_post_deploy_cleanup() {
  step 8 "Post-deploy cleanup (rollback tags + build cache)"

  # Only reached on the [c]ontinue path in step 7. Safe by construction:
  # never runs on aborted/rolled-back deploys, so we won't delete an image
  # we're about to need.
  #
  # Policy:
  #   - Keep the $KEEP_ROLLBACK_TAGS most recent swiss-manager-app:rollback-*
  #     tags. Older rollback tags are removed. Untagging doesn't free disk
  #     until the underlying image is unreferenced — `docker image prune`
  #     below sweeps those.
  #   - `docker image prune -f` removes dangling (untagged) images.
  #     :latest and the kept rollback tags are tagged, so they are untouched.
  #   - `docker builder prune -f --max-used-space ${BUILD_CACHE_MAX_GB}GB`
  #     bounds the build cache to a fixed size, evicting least-recently-used
  #     layers first. Deploys no longer build on prod, so this only drains
  #     legacy cache and caps cache from other compose projects on the box.
  #   - Volumes are NEVER touched here — postgres_data + db_backups are safe.

  log "Disk + docker usage BEFORE cleanup:"
  ssh_remote "df -h / | tail -1; docker system df" >&2 || true

  # Build the deletion list locally so we can show it to the operator before
  # running rmi. `sort -r` orders by creation timestamp descending; `tail -n
  # +$((KEEP+1))` skips the N newest. Empty list ⇒ nothing to do.
  local to_delete
  to_delete=$(remote_read "" "docker images '$IMAGE_NAME' --filter 'reference=$IMAGE_NAME:rollback-*' --format '{{.CreatedAt}}\t{{.Repository}}:{{.Tag}}' | sort -r | tail -n +$((KEEP_ROLLBACK_TAGS + 1)) | cut -f2")
  to_delete="${to_delete//$'\r'/}"

  if [[ -n "$to_delete" ]]; then
    log "Rollback tags to remove (keeping $KEEP_ROLLBACK_TAGS most recent):"
    echo "$to_delete" | sed 's/^/    /' >&2
  else
    log "No stale rollback tags to remove."
  fi

  log "Build cache will be trimmed to at most ${BUILD_CACHE_MAX_GB}GB (least-recently-used evicted first)."

  if ! confirm "Proceed with cleanup?"; then
    log "Skipped post-deploy cleanup. Run '$0 --cleanup' later to reclaim disk."
    return 0
  fi

  if [[ -n "$to_delete" ]]; then
    # Stream the tag list into xargs over ssh; one `docker rmi` per tag so a
    # single bad tag doesn't poison the rest. `-r` skips xargs invocation on
    # empty input (defensive — we already guarded with the if above).
    printf '%s\n' "$to_delete" | ssh_remote "xargs -r -n1 docker rmi" >&2 || \
      log "WARN: one or more 'docker rmi' calls failed; continuing."
  fi

  ssh_remote "docker image prune -f" >&2 || true
  ssh_remote "docker builder prune -f --max-used-space '${BUILD_CACHE_MAX_GB}GB'" >&2 || true

  log "Disk + docker usage AFTER cleanup:"
  ssh_remote "df -h / | tail -1; docker system df" >&2 || true
}

# ─── Rollback ──

# The rollback restores the site, not the offline downloads: only the
# current release is kept on the server (by design, prod's disk is small),
# so there is nothing to switch back to. Say which release stays served and
# how to bring /download in line (docs/plans/offline-single-binary.md,
# finding 45).
downloads_rollback_notice() {
  if [[ -n "${OFFLINE_RELEASE:-}" ]]; then
    log "Offline downloads are NOT rolled back: /download keeps offering $OFFLINE_RELEASE,"
    log "  shipped by this deploy — newer than the site after the rollback. To bring them in line:"
    log "    - deploy the wanted commit again (step 7a ships its binaries), or"
    log "    - remove the 'current' link on the server; /download then says \"not available yet\":"
    log "        ssh $REMOTE_HOST rm '$REMOTE_PATH/downloads/current'"
  else
    log "Offline downloads: this deploy did not switch them (no OFFLINE_RELEASE in the state);"
    log "  /download keeps the release that was served before it."
  fi
}


rollback_code_only() {
  step "R" "Rollback (code-only)"

  if [[ -z "${ROLLBACK_TAG:-}" || -z "${PREV_REMOTE_SHA:-}" ]]; then
    abort "Cannot run code-only rollback: missing ROLLBACK_TAG or PREV_REMOTE_SHA in state"
  fi

  log "Re-tagging $ROLLBACK_TAG as $IMAGE_NAME:latest ..."
  ssh_remote "docker tag '$ROLLBACK_TAG' '$IMAGE_NAME:latest'"

  log "Checking out previous commit on prod ($PREV_REMOTE_SHA) ..."
  ssh_remote "cd '$REMOTE_PATH' && git checkout '$PREV_REMOTE_SHA'"

  log "Recreating containers (all prod services — the checkout moved, so sibling config must revert too) ..."
  remote_compose "up -d --no-build"

  if ! wait_for_health; then
    abort "Rollback container did not become healthy — manual intervention required"
  fi
  if ! check_health_internal; then
    abort "Rollback /api/health failed — manual intervention required"
  fi
  log "Rollback complete. Migrations from this deploy remain applied (additive — old code tolerates them)."
  log "To roll the schema back too, re-run '$0 --rollback' and answer yes to the DB restore prompt."
}

rollback_code_and_db() {
  step "R+DB" "Rollback (code + DB restore)"

  if [[ -z "${BACKUP_FILE:-}" ]]; then
    abort "BACKUP_FILE missing from state — cannot restore DB"
  fi

  log "DESTRUCTIVE: restoring DB from /backups/$BACKUP_FILE — all data created since deploy will be LOST."
  confirm_phrase "Proceed?" "restore" || abort "Cancelled at DB restore"

  # Verify the dump file is intact BEFORE dropping the schema. A corrupt
  # gzip would leave us with a wiped DB and no working backup, which is the
  # worst possible outcome.
  log "Verifying gzip integrity of /backups/$BACKUP_FILE ..."
  if ! ssh_remote "cd '$REMOTE_PATH' && docker compose exec -T '$DB_BACKUP_SERVICE' gunzip -t '/backups/$BACKUP_FILE'"; then
    abort "Backup file is corrupt — refusing to drop schema. Pick a different backup or restore manually."
  fi

  log "Stopping app ..."
  remote_compose "stop $APP_SERVICE"

  # `set -o pipefail` on the remote shell so a psql failure mid-pipe is
  # reported, not masked by gunzip's success. `psql -v ON_ERROR_STOP=1`
  # makes psql exit non-zero on the first SQL error instead of plowing on
  # and reporting "success" on a partial restore.
  log "Dropping public schema ..."
  ssh_remote "set -e; cd '$REMOTE_PATH' && docker compose exec -T '$DB_SERVICE' sh -c 'psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"DROP SCHEMA public CASCADE; CREATE SCHEMA public;\"'"

  log "Restoring from $BACKUP_FILE ..."
  if ! ssh_remote "set -e -o pipefail; cd '$REMOTE_PATH' && docker compose exec -T '$DB_BACKUP_SERVICE' gunzip -c '/backups/$BACKUP_FILE' | docker compose exec -T '$DB_SERVICE' sh -c 'psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -1'"; then
    log "RESTORE FAILED. The DB may be in a partial state. Manual intervention required."
    log "  - Public schema was dropped above; the dump pipe failed during restore."
    log "  - Re-attempt: ssh in and run the gunzip-into-psql pipe manually,"
    log "    or re-run '$0 --rollback' (it will re-drop and re-restore)."
    abort "DB restore failed mid-pipe"
  fi

  # Sanity check: at least one well-known table exists post-restore.
  if ! ssh_remote "cd '$REMOTE_PATH' && docker compose exec -T '$DB_SERVICE' sh -c 'psql -tA -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"SELECT 1 FROM information_schema.tables WHERE table_schema='\\''public'\\'' AND table_name='\\''Tournament'\\''\"' | grep -q 1"; then
    abort "Restore completed but the Tournament table is not present — restore is suspect"
  fi
  log "DB restore verified (Tournament table present)."

  # Code rollback (image retag + git checkout) — only if we have a saved image.
  if [[ -n "${ROLLBACK_TAG:-}" ]]; then
    log "Re-tagging $ROLLBACK_TAG as $IMAGE_NAME:latest ..."
    ssh_remote "docker tag '$ROLLBACK_TAG' '$IMAGE_NAME:latest'"
  else
    log "No previous image tag saved — leaving $IMAGE_NAME:latest as-is."
  fi
  if [[ -n "${PREV_REMOTE_SHA:-}" ]]; then
    log "Checking out previous commit on prod ($PREV_REMOTE_SHA) ..."
    ssh_remote "cd '$REMOTE_PATH' && git checkout '$PREV_REMOTE_SHA'"
  fi

  log "Starting stack (all prod services) ..."
  remote_compose "up -d --no-build"

  if ! wait_for_health; then
    abort "Container did not become healthy after DB restore — manual intervention required"
  fi
  check_health_internal || abort "Internal /api/health failed after DB restore"
  log "Code + DB rollback complete."
}

# ─── Disk cleanup (standalone mode) ──

step_cleanup_disk() {
  step "C" "Reclaim disk on $REMOTE_HOST"

  log "Verifying ssh connectivity to $REMOTE_HOST ..."
  ssh_remote 'echo ok' >/dev/null || abort "Cannot reach $REMOTE_HOST via ssh"

  log "Disk + Docker usage BEFORE:"
  ssh_remote "df -h / && echo && docker system df" >&2 || true

  # docker system prune -a removes all stopped containers, all unused images
  # (not just dangling), and the build cache. Volumes are NOT touched, so the
  # postgres data volume stays intact.
  confirm "Run 'docker system prune -a -f' on $REMOTE_HOST? (keeps volumes — DB safe)" --always-prompt \
    || abort "Cancelled at docker system prune"
  ssh_remote "docker system prune -a -f" >&2

  # Builder cache often survives the above. Pruning it forces the next build
  # to repopulate from scratch (slow once, then fine).
  if confirm "Also run 'docker builder prune -a -f'? Next build will be slow once." --always-prompt; then
    ssh_remote "docker builder prune -a -f" >&2
  else
    log "Skipped builder prune."
  fi

  log "Disk + Docker usage AFTER:"
  ssh_remote "df -h / && echo && docker system df" >&2 || true

  log "Cleanup complete."
}

# ─── Entry ──

main() {
  acquire_lock

  if [[ $MODE == "cleanup" ]]; then
    step_cleanup_disk
    return 0
  fi

  if [[ $MODE == "rollback" ]]; then
    if [[ ! -f "$STATE_FILE" ]]; then
      abort "No state file at $STATE_FILE — manual rollback required (retag image, git checkout previous SHA, restart compose)"
    fi
    # shellcheck disable=SC1090
    source "$STATE_FILE"
    log "Loaded state from $STATE_FILE"
    log "  PREV_REMOTE_SHA = ${PREV_REMOTE_SHA:-<unset>}"
    log "  ROLLBACK_TAG    = ${ROLLBACK_TAG:-<unset>}"
    log "  BACKUP_FILE     = ${BACKUP_FILE:-<unset>}"
    log "  DEPLOY_SHA      = ${DEPLOY_SHA:-<unset>}"
    log "  OFFLINE_RELEASE = ${OFFLINE_RELEASE:-<unset>}"
    downloads_rollback_notice

    confirm_phrase "Rollback the prod stack to $PREV_REMOTE_SHA? The offline downloads stay at ${OFFLINE_RELEASE:-the release served before this deploy}." "rollback" || abort "Cancelled rollback"
    rollback_code_only
    if confirm "Also restore DB from $BACKUP_FILE? (DESTRUCTIVE)" --always-prompt; then
      rollback_code_and_db
    fi
    downloads_rollback_notice
    return 0
  fi

  # Fresh deploy: clear state file
  : > "$STATE_FILE"

  # The step picker: what runs, with the time each step took last time.
  if [[ $DRY_RUN -eq 0 ]]; then TIMINGS_FILE="$DEPLOY_WORK_DIR/step-timings"; fi
  select_steps
  local deploy_started=$SECONDS prompts_before=$PROMPT_SECONDS

  timed preflight step_0_preflight
  timed image step_0a_docker_preflight
  if task_on smoke; then
    timed smoke step_0b_runtime_smoke
  else
    step "0b" "Local container runtime smoke"
    log "SKIPPED (deselected): the image was not booted locally — a failing migration or"
    log "  startup crash shows up only on prod, in step 6's health wait (rollback offered there)."
  fi
  confirm "Proceed with deploy of $DEPLOY_SHA?" || abort "Cancelled at preflight summary"
  if [[ $SKIP_OFFLINE_BINARIES -eq 0 ]]; then
    timed offline step_0c_offline_binaries
  else
    step_0c_offline_binaries
  fi
  timed remote step_1_push
  timed remote step_2_capture_state
  timed remote step_2a_resource_check
  timed remote step_3_backup
  timed remote step_4_transfer
  timed remote step_5_tag_image
  timed remote step_6_ship_image_and_roll
  timed health step_7_health_and_smoke
  if [[ $SKIP_OFFLINE_BINARIES -eq 0 ]]; then
    timed offline step_7a_ship_offline_binaries
  else
    step_7a_ship_offline_binaries
  fi
  if task_on cleanup; then
    timed cleanup step_8_post_deploy_cleanup
  else
    log "Step 8 (post-deploy cleanup) deselected — run '$0 --cleanup' later to reclaim disk."
  fi
  log "Deploy took $(fmt_duration $(( SECONDS - deploy_started - (PROMPT_SECONDS - prompts_before) ))) (without the time waiting at prompts)."
}

# Sourced (scripts/__tests__/deploy-offline-downloads.test.sh drives single
# steps against a local stand-in server): define everything, run nothing.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
