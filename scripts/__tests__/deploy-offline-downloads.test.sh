#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Proof of the offline-downloads part of scripts/deploy.sh
# (docs/plans/offline-single-binary.md, Phase 2b) against a local stand-in
# for the server: deploy.sh is sourced (it runs nothing when sourced), its
# REMOTE_PATH points at a scratch directory, and a fake `ssh` / `scp` first
# on PATH execute "remote" commands and transfers locally. No network.
#
#   bash scripts/__tests__/deploy-offline-downloads.test.sh
#
# Cases: first release, a second release replacing it (only one kept), an
# upload that fails half-way (old release still served, upload discarded),
# an upload killed before it could clean up (the next deploy removes the
# leftover), a corrupted upload (refused by SHA256SUMS, not switched), the
# free-space abort, --skip-offline-binaries (no remote command at all),
# --dry-run of step 7a and of steps 1-8 (every remote command printed, none
# executed), step 0c's refusals (changed tree, no Windows VM), the
# server script's own guards against a wrong directory (finding 44: wrong
# name, `/`, a symlink, no marker, foreign entries, a symlink out) and
# --rollback's notice that the downloads stay (finding 45); signing (step 0c
# signs with scripts/offline/sign.sh, verifies before the smoke, refuses a
# file changed after signing or a missing key pair before the build;
# --skip-signing, an operator's OPENPAIRING_SIGN_COMMAND, --dry-run signs and
# creates nothing), a signed release shipped (.sig + certificate) and the
# server refusing a file SHA256SUMS does not list; the step picker (numbers
# toggle, 'none', 'q', --skip / --with and their refusals, the Windows smoke
# off by default, the binary smokes needing the
# binaries, measured times per step, prompt time left out, a deselected
# Windows smoke needing no VM).
# ──────────────────────────────────────────────────────────
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
DEPLOY="$ROOT/scripts/deploy.sh"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/deploy-downloads-test.XXXXXX")"
trap '[[ -n "${KEEP_WORK:-}" ]] || find "$WORK" -depth -delete 2>/dev/null || true' EXIT

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); echo "  ok   $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  FAIL $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

# ── the stand-in server: fake ssh / scp ──
FAKEBIN="$WORK/bin"
mkdir -p "$FAKEBIN"
export FAKE_LOG="$WORK/remote-calls.log"
cat >"$FAKEBIN/ssh" <<'SH'
#!/usr/bin/env bash
# ssh [-o opt]… host command… → run the command locally (stdin passed on).
while [[ "${1:-}" == -o ]]; do shift 2; done
shift   # the host
echo "ssh $*" >>"$FAKE_LOG"
if [[ -n "${FAKE_SSH_FAIL_MATCH:-}" && "$*" == *"$FAKE_SSH_FAIL_MATCH"* ]]; then exit 255; fi
exec bash -c "$*"
SH
cat >"$FAKEBIN/scp" <<'SH'
#!/usr/bin/env bash
# scp [-o opt]… src… host:dir/ → cp locally. FAKE_SCP_FAIL=1: copy the first
# file, then fail (a dropped connection). FAKE_SCP_CORRUPT=<text>: flip the
# first byte of the file whose name contains <text>, on the way.
while [[ "${1:-}" == -o ]]; do shift 2; done
args=("$@")
dest="${args[-1]#*:}"
unset 'args[-1]'
echo "scp ${args[*]} -> $dest" >>"$FAKE_LOG"
if [[ "${FAKE_SCP_FAIL:-}" == 1 ]]; then cp "${args[0]}" "$dest"; exit 1; fi
cp "${args[@]}" "$dest" || exit 1
if [[ -n "${FAKE_SCP_CORRUPT:-}" ]]; then
  for a in "${args[@]}"; do
    [[ "$(basename "$a")" == *"$FAKE_SCP_CORRUPT"* ]] || continue
    printf 'X' | dd of="$dest/$(basename "$a")" bs=1 seek=0 conv=notrunc status=none
  done
fi
SH
chmod +x "$FAKEBIN/ssh" "$FAKEBIN/scp"
export PATH="$FAKEBIN:$PATH"

REMOTE_ROOT="$WORK/server/swiss-manager"
DL="$REMOTE_ROOT/downloads"
mkdir -p "$REMOTE_ROOT"

# ── releases as step 0c writes them (release-manifest.ts over a fake dist) ──
make_release_dir() {  # make_release_dir <short-commit> → prints the directory
  local short="$1" dist="$WORK/dist-$1" out="$WORK/release-$1"
  local commit="${short}000000000000000000000000000000000"
  commit="${commit:0:40}"
  mkdir -p "$dist"
  head -c 50000 /dev/urandom >"$dist/openpairing-0.1.0-$short-linux-x64"
  head -c 40000 /dev/urandom >"$dist/openpairing-0.1.0-$short-win-x64.exe"
  node -e '
    const fs = require("fs"), crypto = require("crypto"), path = require("path");
    const [dist, version, commit] = process.argv.slice(1);
    const files = ["linux-x64", "win-x64"].map((target) => {
      const name = `openpairing-${version}-${target}${target === "win-x64" ? ".exe" : ""}`;
      const buf = fs.readFileSync(path.join(dist, name));
      return { name, target, size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex"), signed: false };
    });
    fs.writeFileSync(path.join(dist, "manifest.json"), JSON.stringify({ version, commit, builtAt: new Date().toISOString(), files }));
  ' "$dist" "0.1.0-$short" "$commit"
  (cd "$ROOT" && npx tsx scripts/offline/release-manifest.ts "$dist" "$out" >/dev/null) || return 1
  echo "$out"
}

# run_step <name> <step function…> — source deploy.sh in a subshell, point it
# at the stand-in, run the steps; output in $WORK/<name>.out, exit code in RC.
run_steps() {
  local name="$1"; shift
  local steps=("$@")
  (
    [[ -n "${T_CWD:-}" ]] && cd "$T_CWD"
    set --   # deploy.sh parses its own arguments when sourced: give it none
    # shellcheck disable=SC1090
    source "$DEPLOY"
    trap - EXIT
    REMOTE_HOST="deploy@stand-in"
    REMOTE_PATH="$REMOTE_ROOT"
    ASSUME_YES=1
    STATE_FILE="$WORK/state"
    DRY_RUN="${T_DRY_RUN:-0}"
    SKIP_OFFLINE_BINARIES="${T_SKIP:-0}"
    DEPLOY_SHA="${T_SHA:-}"
    OFFLINE_RELEASE_DIR="${T_RELEASE_DIR:-}"
    OFFLINE_RELEASE_VERSION="${T_VERSION:-}"
    [[ -n "${T_RESERVE:-}" ]] && DOWNLOADS_RESERVE_BYTES="$T_RESERVE"
    [[ -n "${T_LOCAL_REPO:-}" ]] && LOCAL_REPO="$T_LOCAL_REPO"
    [[ -n "${T_VM_DIR:-}" ]] && export OPENPAIRING_WINVM_DIR="$T_VM_DIR"
    [[ -n "${T_SKIP_WIN:-}" ]] && SKIP_WINDOWS_SMOKE="$T_SKIP_WIN"
    [[ -n "${T_SKIP_SIGNING:-}" ]] && SKIP_SIGNING="$T_SKIP_SIGNING"
    # Never this machine's own key pair or signing command.
    export OPENPAIRING_SIGN_DIR="${T_SIGN_DIR:-$WORK/no-signing-keys}"
    if [[ -n "${T_SIGN_COMMAND:-}" ]]; then export OPENPAIRING_SIGN_COMMAND="$T_SIGN_COMMAND"; else unset OPENPAIRING_SIGN_COMMAND; fi
    unset OPENPAIRING_SIGN_TRUSTED
    [[ -n "${T_MODE:-}" ]] && MODE="$T_MODE"
    if [[ -n "${T_SKIP_TASKS:-}" ]]; then SKIP_TASKS="$T_SKIP_TASKS"; apply_skip_flags; fi
    [[ -n "${T_TIMINGS:-}" ]] && TIMINGS_FILE="$T_TIMINGS"
    LOCK_FILE_LOCAL="$WORK/deploy.lock"
    for s in "${steps[@]}"; do "$s"; done
  ) >"$WORK/$name.out" 2>&1 </dev/null
  RC=$?
}

served() { readlink "$DL/current" 2>/dev/null; }
# The marker (.openpairing-downloads) is left out; case 1 checks it once.
entries() { find "$DL" -mindepth 1 -maxdepth 1 ! -name .openpairing-downloads -printf '%f\n' 2>/dev/null | LC_ALL=C sort | tr '\n' ' '; }

R1="$(make_release_dir aaaaaaa)" || { echo "could not build release 1"; exit 1; }
R2="$(make_release_dir bbbbbbb)" || { echo "could not build release 2"; exit 1; }
R3="$(make_release_dir ccccccc)" || { echo "could not build release 3"; exit 1; }

echo "1. first release (no downloads directory yet)"
: >"$FAKE_LOG"
T_RELEASE_DIR="$R1" T_VERSION="0.1.0-aaaaaaa" run_steps first step_7a_ship_offline_binaries
check "step 7a exits 0"                         '[[ $RC -eq 0 ]]'
first="$(served)"
check "current -> the 0.1.0-aaaaaaa release"    '[[ "$first" == 0.1.0-aaaaaaa-* && -z "${first//[^\/]/}" ]]'
check "relative symlink (survives the bind mount)" '[[ "$(readlink "$DL/current")" != /* ]]'
check "release holds 2 binaries + manifest + sums" '[[ $(find "$DL/current/" -maxdepth 1 -type f | wc -l) -eq 4 ]]'
check "served files verify against SHA256SUMS"  '(cd "$DL/current" && sha256sum --check --quiet --strict SHA256SUMS)'
check "files world-readable (Caddy runs as another user)" '[[ -z "$(find "$DL/current/" -type f ! -perm -0004)" ]]'
check "only current + its release on disk"      '[[ "$(entries)" == "$first current " ]]'
check "the marker was written by prepare"       '[[ -f "$DL/.openpairing-downloads" ]]'
check "the page can read it (manifest valid)"   'OFFLINE_DOWNLOADS_DIR="$DL/current" node --import tsx -e "import(\"$ROOT/src/lib/offline/downloads/read.ts\").then(async (m) => { const r = await (m.readDownloadManifest ?? m.default.readDownloadManifest)(); process.exit(r.state === \"available\" && r.manifest.version === \"0.1.0-aaaaaaa\" ? 0 : 1) })"'
check "upload used scp, switch ran over ssh"    'grep -q "^scp " "$FAKE_LOG" && grep -q "commit" "$FAKE_LOG"'
check "time reported"                           'grep -q "step 7a took" "$WORK/first.out"'

sleep 1   # a distinct UTC stamp for the next release name
echo "2. a second release replaces the first"
T_RELEASE_DIR="$R2" T_VERSION="0.1.0-bbbbbbb" run_steps second step_7a_ship_offline_binaries
second="$(served)"
check "step 7a exits 0"                         '[[ $RC -eq 0 ]]'
check "current -> the 0.1.0-bbbbbbb release"    '[[ "$second" == 0.1.0-bbbbbbb-* ]]'
check "the first release is removed"            '[[ "$(entries)" == "$second current " ]]'

echo "3. an upload that fails half-way"
: >"$FAKE_LOG"
FAKE_SCP_FAIL=1 T_RELEASE_DIR="$R3" T_VERSION="0.1.0-ccccccc" run_steps scpfail step_7a_ship_offline_binaries
check "deploy aborts (exit 1)"                  '[[ $RC -eq 1 ]]'
check "says the previous release stays served"  'grep -q "previous release stays served" "$WORK/scpfail.out"'
check "current unchanged"                       '[[ "$(served)" == "$second" ]]'
check "the partial upload is discarded"         '[[ "$(entries)" == "$second current " ]]'
check "previous files intact"                   '(cd "$DL/current" && sha256sum --check --quiet --strict SHA256SUMS)'

echo "4. an upload killed before it could clean up"
FAKE_SCP_FAIL=1 FAKE_SSH_FAIL_MATCH="discard" T_RELEASE_DIR="$R3" T_VERSION="0.1.0-ccccccc" run_steps killed step_7a_ship_offline_binaries
check "deploy aborts"                           '[[ $RC -eq 1 ]]'
check "a hidden leftover .new-* stays, current unchanged" '[[ "$(served)" == "$second" && "$(entries)" == ".new-0.1.0-ccccccc-"*" $second current " ]]'
sleep 1
T_RELEASE_DIR="$R3" T_VERSION="0.1.0-ccccccc" run_steps afterkill step_7a_ship_offline_binaries
third="$(served)"
check "the next deploy ships"                   '[[ $RC -eq 0 && "$third" == 0.1.0-ccccccc-* ]]'
check "and removes the leftover"                '[[ "$(entries)" == "$third current " ]]'

echo "5. a corrupted upload (a binary, manifest.json, SHA256SUMS)"
for part in win-x64.exe manifest.json SHA256SUMS; do
  sleep 1
  FAKE_SCP_CORRUPT="$part" T_RELEASE_DIR="$R1" T_VERSION="0.1.0-aaaaaaa" run_steps "corrupt-$part" step_7a_ship_offline_binaries
  check "$part damaged: deploy aborts"            '[[ $RC -eq 1 ]]'
  check "$part damaged: refused on the server"    'grep -q "does not match its SHA256SUMS" "$WORK/corrupt-$part.out"'
  check "$part damaged: current unchanged, upload discarded" '[[ "$(served)" == "$third" && "$(entries)" == "$third current " ]]'
done

echo "6. not enough free disk"
: >"$FAKE_LOG"
T_RESERVE=$(( 1 << 60 )) T_RELEASE_DIR="$R1" T_VERSION="0.1.0-aaaaaaa" run_steps nospace step_7a_ship_offline_binaries
check "deploy aborts"                           '[[ $RC -eq 1 ]]'
check "clear message (MB free / needed)"        'grep -q "not enough free disk for the upload" "$WORK/nospace.out"'
check "nothing transferred"                     '! grep -q "^scp " "$FAKE_LOG"'
check "current unchanged, no upload directory"  '[[ "$(served)" == "$third" && "$(entries)" == "$third current " ]]'

echo "7. --skip-offline-binaries"
: >"$FAKE_LOG"
before="$(find "$DL" -printf '%p %s %T@\n' | sort)"
T_SKIP=1 run_steps skip step_0c_offline_binaries step_7a_ship_offline_binaries
check "steps 0c and 7a exit 0"                  '[[ $RC -eq 0 ]]'
check "no remote command, no transfer"          '[[ ! -s "$FAKE_LOG" ]]'
check "downloads untouched"                     '[[ "$(find "$DL" -printf "%p %s %T@\n" | sort)" == "$before" ]]'
check "says the downloads stay"                 'grep -q "skip-offline-binaries" "$WORK/skip.out"'

echo "8. --dry-run of step 7a"
: >"$FAKE_LOG"
T_DRY_RUN=1 T_RELEASE_DIR="$R1" T_VERSION="0.1.0-aaaaaaa" run_steps dry7a step_7a_ship_offline_binaries
check "exits 0"                                 '[[ $RC -eq 0 ]]'
check "nothing executed remotely"               '[[ ! -s "$FAKE_LOG" ]]'
check "downloads untouched"                     '[[ "$(find "$DL" -printf "%p %s %T@\n" | sort)" == "$before" ]]'
check "prints prepare / scp / commit"           'grep -q "\[dry-run\] ssh deploy@stand-in bash -s -- prepare" "$WORK/dry7a.out" && grep -q "\[dry-run\] scp .*SHA256SUMS .*manifest.json .*openpairing-0.1.0-aaaaaaa-win-x64.exe deploy@stand-in:.*/downloads/.new-0.1.0-aaaaaaa-" "$WORK/dry7a.out" && grep -q "\[dry-run\] ssh deploy@stand-in bash -s -- commit" "$WORK/dry7a.out"'
check "does not claim a switch"                 'grep -q "\[dry-run\] would switch" "$WORK/dry7a.out" && ! grep -q "^.\{11\}Downloads switched" "$WORK/dry7a.out"'
check "prints the script the server would run"  'grep -q "\[dry-run\]   | .*sha256sum --check" "$WORK/dry7a.out"'

echo "9. --dry-run of steps 1-8 (stub docker, a tiny repo for the tarball)"
: >"$FAKE_LOG"
cat >"$FAKEBIN/docker" <<'SH'
#!/usr/bin/env bash
# Local docker for the dry run: the image exists, its arch and layers.
case "$*" in
  "images -q"*) echo "sha256:dryrunimage" ;;
  *"{{.Architecture}}"*) echo amd64 ;;
  *"RootFS.Layers"*) echo '["sha256:l1"]' ;;
  *) echo "unexpected local docker call: $*" >&2; exit 1 ;;
esac
SH
chmod +x "$FAKEBIN/docker"
TINY="$WORK/tiny-repo"
mkdir -p "$TINY" && echo x >"$TINY/file"
T_DRY_RUN=1 T_SHA="0123456789abcdef0123456789abcdef01234567" T_LOCAL_REPO="$TINY" \
  T_RELEASE_DIR="$R1" T_VERSION="0.1.0-aaaaaaa" \
  run_steps dryall step_1_push step_2_capture_state step_2a_resource_check step_3_backup step_4_transfer \
    step_5_tag_image step_6_ship_image_and_roll step_7_health_and_smoke step_7a_ship_offline_binaries step_8_post_deploy_cleanup
rm "$FAKEBIN/docker"
check "all steps run through (exit 0)"          '[[ $RC -eq 0 ]] || { tail -20 "$WORK/dryall.out"; false; }'
check "nothing executed remotely"               '[[ ! -s "$FAKE_LOG" ]]'
check "downloads untouched"                     '[[ "$(find "$DL" -printf "%p %s %T@\n" | sort)" == "$before" ]]'
for step in 1 2 2a 3 4 5 6 7 7a 8; do
  check "step $step ran"                        "grep -q '  Step $step:' '$WORK/dryall.out'"
done
check "git push only printed"                   'grep -q "\[dry-run\] git push origin master" "$WORK/dryall.out" || grep -q "nothing to push" "$WORK/dryall.out"'
check "tarball / image transfers only printed"  'grep -q "\[dry-run\] scp .*openpairing2-deploy-" "$WORK/dryall.out" && grep -q "\[dry-run\] scp .*openpairing2-image-" "$WORK/dryall.out"'
check "the roll only printed"                   'grep -q "\[dry-run\] ssh deploy@stand-in cd .* docker compose --profile .prod. up -d --no-build" "$WORK/dryall.out"'
check "downloads dir created before the roll (printed)" 'grep -q "\[dry-run\] ssh deploy@stand-in mkdir -p .*/downloads" "$WORK/dryall.out"'
check "tarball excludes the binaries"           'grep -q "dist-offline" "$DEPLOY" && grep -q -- "--exclude=.\./dist-offline." "$DEPLOY"'
check "external curl only printed"              'grep -q "\[dry-run\] curl --fail" "$WORK/dryall.out"'

echo "10. step 0c refusals"
CLEAN="$WORK/clean-repo"
mkdir -p "$CLEAN" && git -C "$CLEAN" init -q && git -C "$CLEAN" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
DIRTY="$WORK/dirty-repo"
mkdir -p "$DIRTY" && git -C "$DIRTY" init -q && echo x >"$DIRTY/changed"
T_CWD="$DIRTY" T_SHA=abc run_steps dirty step_0c_offline_binaries
check "a changed tree is refused before the build" '[[ $RC -eq 1 ]] && grep -q "would not come from" "$WORK/dirty.out"'
T_CWD="$CLEAN" T_VM_DIR="$WORK/no-vm" T_SHA=abc run_steps novm step_0c_offline_binaries
check "no Windows VM: refused without the flag"    '[[ $RC -eq 1 ]] && grep -q "refusing to ship an unsmoked Windows binary" "$WORK/novm.out"'
check "… saying why and how to set it up"          'grep -q "no base image in $WORK/no-vm/images" "$WORK/novm.out" && grep -q "bootstrap-deploy.sh" "$WORK/novm.out"'
check "… before anything was built"                '! grep -q "Building both binaries" "$WORK/novm.out"'
T_CWD="$CLEAN" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SKIP_SIGNING=1 T_SHA=abc run_steps novmflag step_0c_offline_binaries
check "with --skip-windows-smoke: loud warning, goes on to the build" 'grep -q "WARNING: the Windows binary ships WITHOUT a smoke test" "$WORK/novmflag.out" && grep -q "Building both binaries" "$WORK/novmflag.out"'

T_CWD="$CLEAN" T_VM_DIR="$WORK/no-vm" T_SKIP_TASKS=windows-smoke,linux-smoke T_SKIP_SIGNING=1 T_SHA=abc run_steps novmpick step_0c_offline_binaries
check "windows-smoke deselected: no VM check, loud warning, goes on to the build" '! grep -q "no base image" "$WORK/novmpick.out" && grep -q "WARNING: Windows binary smoke deselected" "$WORK/novmpick.out" && grep -q "Building both binaries" "$WORK/novmpick.out"'

echo "10a. the step picker"
picker() {   # picker <name> <stdin> <bash after sourcing…>
  local name="$1" input="$2"; shift 2
  local script="$*"   # before `set --` empties the arguments
  (
    set --
    # shellcheck disable=SC1090
    source "$DEPLOY"
    trap - EXIT
    STATE_FILE="$WORK/picker-state"; : >"$STATE_FILE"
    eval "$script"
  ) <<<"$input" >"$WORK/$name.out" 2>&1
  RC=$?
}
picker toggle $'4 5\n9\n\n' 'choose_steps; for k in test build windows-smoke lint; do task_on $k && echo "on $k" || echo "off $k"; done'
check "numbers toggle steps, Enter starts"      'grep -q "^off test" "$WORK/toggle.out" && grep -q "^off build" "$WORK/toggle.out" && grep -q "^off windows-smoke" "$WORK/toggle.out" && grep -q "^on lint" "$WORK/toggle.out"'
check "every optional step listed, numbered"    'grep -qE "^ +10 \[x\] +Step 8" "$WORK/toggle.out" && grep -qE "^ +\[=\] +Step 0a" "$WORK/toggle.out"'
picker none $'none\n4\n\n' 'choose_steps; for k in test lint cleanup; do task_on $k && echo "on $k" || echo "off $k"; done'
check "'none' deselects every optional step"     'grep -q "^on test" "$WORK/none.out" && grep -q "^off lint" "$WORK/none.out" && grep -q "^off cleanup" "$WORK/none.out"'
picker quit $'q\n' 'choose_steps; echo started'
check "'q' quits before anything ran"            '[[ $RC -eq 1 ]] && grep -q "Cancelled at the step selection" "$WORK/quit.out" && ! grep -q started "$WORK/quit.out"'
picker smokes '' 'TASK_ON[offline]=0; task_on linux-smoke && echo on || echo off; print_step_plan'
check "a binary smoke needs the binaries"        'grep -q "^off" "$WORK/smokes.out" && grep -qE "\[-\] +Step 0c +Linux" "$WORK/smokes.out"'
picker skipflag '' 'SKIP_TASKS="test, cleanup"; select_steps; echo "offline=$SKIP_OFFLINE_BINARIES"; cat "$STATE_FILE"'
check "--skip deselects, logged and kept in the state" 'grep -q "Deselected: test windows-smoke cleanup" "$WORK/skipflag.out" && grep -q "SKIPPED_STEPS=test" "$WORK/skipflag.out" && grep -q "offline=0" "$WORK/skipflag.out"'
picker skipoffline '' 'SKIP_TASKS=offline; select_steps; echo "offline=$SKIP_OFFLINE_BINARIES"'
check "--skip offline = --skip-offline-binaries" 'grep -q "offline=1" "$WORK/skipoffline.out"'
picker skipbad '' 'SKIP_TASKS=image; apply_skip_flags'
check "a step that always runs cannot be skipped" '[[ $RC -eq 1 ]] && grep -q "this step always runs" "$WORK/skipbad.out"'
picker defaultoff '' 'select_steps; task_on windows-smoke && echo "win on" || echo "win off"; task_on linux-smoke && echo "linux on" || echo "linux off"; cat "$STATE_FILE"'
check "the Windows smoke is off by default"      'grep -q "^win off" "$WORK/defaultoff.out" && grep -q "^linux on" "$WORK/defaultoff.out" && grep -qE "^ +9 \[ \] +Step 0c +Windows" "$WORK/defaultoff.out" && grep -q "SKIPPED_STEPS=windows-smoke" "$WORK/defaultoff.out"'
picker withflag '' 'WITH_TASKS=windows-smoke; select_steps; task_on windows-smoke && echo "win on" || echo "win off"; bootstrap_flags'
check "--with windows-smoke selects it (VM needed again)" 'grep -q "^win on" "$WORK/withflag.out" && grep -q "All steps selected" "$WORK/withflag.out" && ! grep -q -- "--no-windows-vm" "$WORK/withflag.out"'
picker defaultoffvm '' 'select_steps; bootstrap_flags'
check "off by default: the bootstrap needs no VM" 'grep -q -- "--no-windows-vm" "$WORK/defaultoffvm.out"'
picker withtoggle $'9\n\n' 'apply_default_selection; choose_steps; task_on windows-smoke && echo "win on" || echo "win off"'
check "the picker can select it"                 'grep -q "^win on" "$WORK/withtoggle.out"'
picker skipunknown '' 'SKIP_TASKS=tests; apply_skip_flags'
check "an unknown step is refused"               '[[ $RC -eq 1 ]] && grep -q "no such step" "$WORK/skipunknown.out"'
picker timing '' 'TIMINGS_FILE="$WORK/timings"; DRY_RUN=0; slow() { sleep 1; timed linux-smoke sleep 3; }; timed offline slow; LAST_SECS=(); load_timings; print_step_plan'
# $SECONDS counts whole seconds, so each time is ±1 s: the ranges below still
# tell a subtracted nested / prompt time from one counted twice.
check "timed: own time per key, nested time apart" 'grep -qxE "offline [0-2]" "$WORK/timings" && grep -qxE "linux-smoke [2-4]" "$WORK/timings"'
check "the next plan shows the measured time"    'grep -qE "Linux binary smoke.* [2-4]s last" "$WORK/timing.out" && grep -qE "Windows binary smoke.* ~$" "$WORK/timing.out"'
picker timingdry '' 'TIMINGS_FILE="$WORK/timings-dry"; DRY_RUN=1; timed offline true'
check "a dry run measures nothing"               '[[ ! -e "$WORK/timings-dry" ]]'
picker prompts '' 'TIMINGS_FILE="$WORK/timings-prompt"; DRY_RUN=0; ASSUME_YES=0; ask() { sleep 1; confirm "go?" < <(sleep 4; echo y); }; slowask() { sleep 2; ask; }; t0=$SECONDS; timed remote slowask; echo "elapsed $(( SECONDS - t0 ))"'
check "time at a prompt is left out"             'grep -qxE "remote [2-4]" "$WORK/timings-prompt" && grep -qE "^elapsed [6-8]$" "$WORK/prompts.out"'

echo "10b. step 0c signing"
if command -v osslsigncode >/dev/null && command -v openssl >/dev/null; then
  SIGNKEYS="$WORK/signing-keys"
  OPENPAIRING_SIGN_DIR="$SIGNKEYS" "$ROOT/scripts/offline/sign-setup.sh" >/dev/null || bad "sign-setup.sh for the test"
  # A repository whose build / smoke are stand-ins: the build writes a crafted PE and
  # a Linux file into dist-offline/, signs them with OPENPAIRING_SIGN_COMMAND as the
  # packager does and writes the build manifest; the smoke records what it got and
  # stops step 0c (exit 1) — nothing after it is wanted here.
  FAKE="$WORK/fake-repo"
  mkdir -p "$FAKE/scripts" "$FAKE/e2e"
  export FAKE_BUILD_LOG="$WORK/fake-build.log" FAKE_TINY_PE="$ROOT/scripts/offline/__tests__/tiny-pe.mjs"
  cat >"$FAKE/scripts/build-offline.mjs" <<'JS'
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const { tinyPe } = await import(process.env.FAKE_TINY_PE);
fs.appendFileSync(process.env.FAKE_BUILD_LOG, `SIGN_COMMAND=${process.env.OPENPAIRING_SIGN_COMMAND ?? ""}\n`);
fs.mkdirSync("dist-offline", { recursive: true });
const files = [["openpairing-0.1.0-fake-linux-x64", "linux-x64", Buffer.from("elf ".repeat(500))], ["openpairing-0.1.0-fake-win-x64.exe", "win-x64", tinyPe(3)]];
const out = [];
for (const [name, target, data] of files) {
  fs.writeFileSync(`dist-offline/${name}`, data);
  let signature = "none";
  if (process.env.OPENPAIRING_SIGN_COMMAND) {
    execFileSync(process.env.OPENPAIRING_SIGN_COMMAND, [`dist-offline/${name}`, target], { stdio: "inherit" });
    signature = "self-signed";
  }
  const b = fs.readFileSync(`dist-offline/${name}`);
  out.push({ name, target, size: b.length, sha256: createHash("sha256").update(b).digest("hex"), signed: false, signature });
}
fs.writeFileSync("dist-offline/manifest.json", JSON.stringify({ version: "0.1.0-fake", commit: "abc", builtAt: new Date().toISOString(), files: out }));
if (process.env.FAKE_TAMPER) fs.appendFileSync(`dist-offline/${files[1][0]}`, "x");
JS
  cat >"$FAKE/e2e/run.sh" <<'SH'
#!/usr/bin/env bash
echo "SMOKE $*" >>"$FAKE_BUILD_LOG"
exit 1
SH
  chmod +x "$FAKE/e2e/run.sh"
  printf 'dist-offline/\n' >"$FAKE/.gitignore"
  git -C "$FAKE" init -q && git -C "$FAKE" add -A && git -C "$FAKE" -c user.email=t@t -c user.name=t commit -q -m fake
  fresh_dist() { [[ -d "$FAKE/dist-offline" ]] && find "$FAKE/dist-offline" -depth -mindepth 1 -delete; : >"$FAKE_BUILD_LOG"; }
  keys_before="$(find "$SIGNKEYS" -printf '%p %s %T@\n' | sort)"

  fresh_dist
  T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$SIGNKEYS" T_SHA=abc run_steps sign-default step_0c_offline_binaries
  check "default: the build signs with scripts/offline/sign.sh" 'grep -qx "SIGN_COMMAND=$ROOT/scripts/offline/sign.sh" "$FAKE_BUILD_LOG"'
  check "… both signatures verified (sign.sh --verify)" 'grep -q "openpairing-0.1.0-fake-win-x64.exe: signature ok (win-x64)" "$WORK/sign-default.out" && grep -q "openpairing-0.1.0-fake-linux-x64: signature ok (linux-x64)" "$WORK/sign-default.out"'
  check "… before the smoke, which got the signed files" 'grep -q "^SMOKE --driver binary --no-build" "$FAKE_BUILD_LOG" && [[ $(grep -n "signature ok" "$WORK/sign-default.out" | tail -1 | cut -d: -f1) -lt $(grep -n "Smoke: Linux binary" "$WORK/sign-default.out" | cut -d: -f1) ]]'
  check "… .sig and certificate beside the binaries" '[[ -f "$FAKE/dist-offline/openpairing-0.1.0-fake-linux-x64.sig" && -f "$FAKE/dist-offline/openpairing-codesign.crt" ]]'
  check "… names the certificate fingerprint" 'grep -q "certificate SHA-256 [0-9A-F:]\{95\}" "$WORK/sign-default.out"'

  fresh_dist
  FAKE_TAMPER=1 T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$SIGNKEYS" T_SHA=abc run_steps sign-tamper step_0c_offline_binaries
  check "a file changed after signing: refused before the smoke" '[[ $RC -eq 1 ]] && grep -q "changed after the build signed it" "$WORK/sign-tamper.out" && ! grep -q "^SMOKE" "$FAKE_BUILD_LOG"'

  fresh_dist
  T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$WORK/no-keys-here" T_SHA=abc run_steps sign-nokeys step_0c_offline_binaries
  check "no key pair: refused before the build" '[[ $RC -eq 1 ]] && ! grep -q "Building both binaries" "$WORK/sign-nokeys.out" && [[ ! -s "$FAKE_BUILD_LOG" ]]'
  check "… naming the fix (bootstrap, --skip-signing)" 'grep -q "Cannot sign the offline binaries" "$WORK/sign-nokeys.out" && grep -q "bootstrap-deploy.sh" "$WORK/sign-nokeys.out" && grep -q -- "--skip-signing" "$WORK/sign-nokeys.out"'
  check "… and created no key"                 '[[ ! -e "$WORK/no-keys-here" ]]'

  fresh_dist
  T_DRY_RUN=1 T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$SIGNKEYS" T_SHA=abc run_steps sign-dry step_0c_offline_binaries
  check "--dry-run: built unsigned, says what would sign" 'grep -qx "SIGN_COMMAND=" "$FAKE_BUILD_LOG" && grep -q "\[dry-run\] the binaries are built UNSIGNED" "$WORK/sign-dry.out" && grep -q "\[dry-run\].*sign.sh <file> <target>" "$WORK/sign-dry.out"'
  check "… no signature, no certificate written" '[[ ! -e "$FAKE/dist-offline/openpairing-0.1.0-fake-linux-x64.sig" && ! -e "$FAKE/dist-offline/openpairing-codesign.crt" ]]'
  check "… the key directory untouched"        '[[ "$(find "$SIGNKEYS" -printf "%p %s %T@\n" | sort)" == "$keys_before" ]]'
  fresh_dist
  T_DRY_RUN=1 T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$WORK/no-keys-dry" T_SHA=abc run_steps sign-dry-nokeys step_0c_offline_binaries
  check "--dry-run without a key pair: says so, creates none" '[[ $RC -eq 1 ]] && grep -q "Cannot sign" "$WORK/sign-dry-nokeys.out" && [[ ! -e "$WORK/no-keys-dry" ]]'

  fresh_dist
  T_SKIP_SIGNING=1 T_SIGN_COMMAND="$ROOT/scripts/offline/sign.sh" T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$SIGNKEYS" T_SHA=abc run_steps sign-skip step_0c_offline_binaries
  check "--skip-signing: loud warning, unsigned build (even with OPENPAIRING_SIGN_COMMAND set)" 'grep -q "WARNING: --skip-signing" "$WORK/sign-skip.out" && grep -qx "SIGN_COMMAND=" "$FAKE_BUILD_LOG" && grep -q "openpairing-0.1.0-fake-win-x64.exe: unsigned" "$WORK/sign-skip.out"'

  cat >"$FAKEBIN/operator-signer" <<'SH'
#!/usr/bin/env bash
echo "operator signed $1 $2" >>"$FAKE_BUILD_LOG"
SH
  chmod +x "$FAKEBIN/operator-signer"
  fresh_dist
  T_SIGN_COMMAND="$FAKEBIN/operator-signer" T_CWD="$FAKE" T_VM_DIR="$WORK/no-vm" T_SKIP_WIN=1 T_SIGN_DIR="$WORK/no-keys-op" T_SHA=abc run_steps sign-operator step_0c_offline_binaries
  check "an operator's OPENPAIRING_SIGN_COMMAND wins (no key pair needed)" 'grep -qx "SIGN_COMMAND=$FAKEBIN/operator-signer" "$FAKE_BUILD_LOG" && grep -q "operator signed dist-offline/openpairing-0.1.0-fake-win-x64.exe win-x64" "$FAKE_BUILD_LOG" && grep -q "signed by the operator.s command" "$WORK/sign-operator.out" && grep -q "^SMOKE" "$FAKE_BUILD_LOG"'
else
  echo "  skip: osslsigncode / openssl not installed"
fi

echo "10c. a signed release ships its .sig and certificate"
SIGNED_DIST="$WORK/dist-signed"
mkdir -p "$SIGNED_DIST"
head -c 30000 /dev/urandom >"$SIGNED_DIST/openpairing-0.1.0-ddddddd-linux-x64"
head -c 20000 /dev/urandom >"$SIGNED_DIST/openpairing-0.1.0-ddddddd-win-x64.exe"
head -c 384 /dev/urandom >"$SIGNED_DIST/openpairing-0.1.0-ddddddd-linux-x64.sig"
printf -- '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n' >"$SIGNED_DIST/openpairing-codesign.crt"
node -e '
  const fs = require("fs"), crypto = require("crypto"), path = require("path");
  const [dist] = process.argv.slice(1);
  const meta = (name) => { const b = fs.readFileSync(path.join(dist, name)); return { name, size: b.length, sha256: crypto.createHash("sha256").update(b).digest("hex") }; };
  const files = [
    { ...meta("openpairing-0.1.0-ddddddd-linux-x64"), target: "linux-x64", signed: false, signature: "self-signed", detachedSignature: meta("openpairing-0.1.0-ddddddd-linux-x64.sig") },
    { ...meta("openpairing-0.1.0-ddddddd-win-x64.exe"), target: "win-x64", signed: false, signature: "self-signed" },
  ];
  fs.writeFileSync(path.join(dist, "manifest.json"), JSON.stringify({ version: "0.1.0-ddddddd", commit: "d".repeat(40), builtAt: new Date().toISOString(), files, certificate: meta("openpairing-codesign.crt") }));
' "$SIGNED_DIST"
RS="$WORK/release-signed"
(cd "$ROOT" && npx tsx scripts/offline/release-manifest.ts "$SIGNED_DIST" "$RS" >/dev/null) || bad "release-manifest.ts on a signed build"
sleep 1
before_signed="$(served)"
T_RELEASE_DIR="$RS" T_VERSION="0.1.0-ddddddd" run_steps signed step_7a_ship_offline_binaries
signed_rel="$(served)"
check "step 7a exits 0, switched"               '[[ $RC -eq 0 && "$signed_rel" == 0.1.0-ddddddd-* && "$signed_rel" != "$before_signed" ]]'
check "served: binaries, .sig, certificate, manifest, sums" '[[ $(find "$DL/current/" -maxdepth 1 -type f | wc -l) -eq 6 && -f "$DL/current/openpairing-0.1.0-ddddddd-linux-x64.sig" && -f "$DL/current/openpairing-codesign.crt" ]]'
check "all of them checked by SHA256SUMS"       '(cd "$DL/current" && sha256sum --check --quiet --strict SHA256SUMS) && [[ $(wc -l <"$DL/current/SHA256SUMS") -eq 4 ]]'
check "the page reads it: certificate + signature file" 'OFFLINE_DOWNLOADS_DIR="$DL/current" node --import tsx -e "import(\"$ROOT/src/lib/offline/downloads/read.ts\").then(async (m) => { const r = await (m.readDownloadManifest ?? m.default.readDownloadManifest)(); process.exit(r.state === \"available\" && r.manifest.certificate === \"openpairing-codesign.crt\" && r.manifest.files.some((f) => f.signatureFile) ? 0 : 1) })"'
sleep 1
FAKE_SCP_CORRUPT=".sig" T_RELEASE_DIR="$RS" T_VERSION="0.1.0-ddddddd" run_steps corrupt-sig step_7a_ship_offline_binaries
check "a damaged .sig: refused, not switched"   '[[ $RC -eq 1 && "$(served)" == "$signed_rel" ]] && grep -q "does not match its SHA256SUMS" "$WORK/corrupt-sig.out"'

echo "11. the server script refuses a wrong directory (finding 44)"
REMOTE_SH="$ROOT/scripts/offline/downloads-remote.sh"
G="$WORK/guards"
mkdir -p "$G"
snap() { find "$1" -printf '%p %y %s %T@\n' 2>/dev/null | LC_ALL=C sort; }
# A deployment root as an empty / mistyped variable would hand it over.
DEPLOYMENT="$G/swiss-manager"
mkdir -p "$DEPLOYMENT/src" "$DEPLOYMENT/old-1.0-x"
echo keep >"$DEPLOYMENT/docker-compose.yml"
echo '{}' >"$DEPLOYMENT/old-1.0-x/manifest.json"; : >"$DEPLOYMENT/old-1.0-x/SHA256SUMS"
mkdir -p "$DEPLOYMENT/.new-x"
SHA0="$(printf '0%.0s' {1..64})"
before_g="$(snap "$G")"
for args in "prepare $DEPLOYMENT r-1 1 0" "commit $DEPLOYMENT r-1 $SHA0 $SHA0" "discard $DEPLOYMENT x" "status $DEPLOYMENT" \
            "prepare $DEPLOYMENT/ r-1 1 0" "commit $G/download r-1 $SHA0 $SHA0" "prepare relative/downloads r-1 1 0"; do
  bash "$REMOTE_SH" $args >"$WORK/guard.out" 2>&1
  rc=$?
  label="${args//$G\//}"; label="${label//$SHA0/<sha>}"
  check "refused: $label"                         "[[ $rc -eq 2 ]] && grep -q 'downloads' '$WORK/guard.out'"
done
check "… nothing changed in the scratch tree"   '[[ "$(snap "$G")" == "$before_g" ]]'
bash "$REMOTE_SH" status / >"$WORK/guard.out" 2>&1; rc=$?
check "/ refused"                                '[[ $rc -eq 2 ]] && grep -q "refusing /" "$WORK/guard.out"'
mkdir -p "$G/real-target"; echo keep >"$G/real-target/file"
ln -s "$G/real-target" "$G/link"; mkdir -p "$G/link-parent"; ln -s "$G/real-target" "$G/link-parent/downloads"
before_g="$(snap "$G")"
for c in "prepare r-1 1 0" "commit r-1 $SHA0 $SHA0" "discard x" "status"; do
  set -- $c
  bash "$REMOTE_SH" "$1" "$G/link-parent/downloads" "${@:2}" >"$WORK/guard.out" 2>&1; rc=$?
  check "symlinked downloads refused: $1"        '[[ $rc -eq 2 ]] && grep -q "is a symlink" "$WORK/guard.out"'
done
set --
check "… its target untouched"                   '[[ "$(snap "$G")" == "$before_g" ]]'
for c in "commit r-1 $SHA0 $SHA0" "discard x" "status"; do
  set -- $c
  bash "$REMOTE_SH" "$1" "$G/missing/downloads" "${@:2}" >"$WORK/guard.out" 2>&1; rc=$?
  check "missing downloads refused: $1"          '[[ $rc -eq 2 && ! -e "$G/missing" ]]'
done
set --
bash "$REMOTE_SH" prepare "$G/missing/downloads" r-1 1 0 >"$WORK/guard.out" 2>&1; rc=$?
check "prepare does not create a parent chain"   '[[ $rc -eq 2 && ! -e "$G/missing" ]] && grep -q "parent" "$WORK/guard.out"'

# A directory named downloads that never saw a prepare: commit refuses.
NOMARK="$G/nomark/downloads"
mkdir -p "$NOMARK/.new-r-1" "$NOMARK/old-release"
echo '{}' >"$NOMARK/old-release/manifest.json"; : >"$NOMARK/old-release/SHA256SUMS"
before_g="$(snap "$NOMARK")"
bash "$REMOTE_SH" commit "$NOMARK" r-1 "$SHA0" "$SHA0" >"$WORK/guard.out" 2>&1; rc=$?
check "no marker: commit refused"                '[[ $rc -eq 2 ]] && grep -q "no .openpairing-downloads marker" "$WORK/guard.out"'
check "… nothing deleted"                        '[[ "$(snap "$NOMARK")" == "$before_g" ]]'

# Foreign entries and a symlink out survive a release switch.
FD="$G/foreign/downloads"
mkdir -p "$(dirname "$FD")"
OUTSIDE="$G/outside"
mkdir -p "$OUTSIDE/sub"; echo precious >"$OUTSIDE/sub/data"
echo '{}' >"$OUTSIDE/manifest.json"; : >"$OUTSIDE/SHA256SUMS"   # looks like a release: still not followed
ship() {  # ship <release> → prepare, upload two files, commit; output in $WORK/ship.out
  local up
  up="$(bash "$REMOTE_SH" prepare "$FD" "$1" 1 0)" || return 1
  echo "bin $1" >"$up/openpairing-bin"
  (cd "$up" && sha256sum openpairing-bin >SHA256SUMS)
  printf '{"version":"%s"}\n' "$1" >"$up/manifest.json"
  bash "$REMOTE_SH" commit "$FD" "$1" "$(sha256sum "$up/manifest.json" | cut -d' ' -f1)" \
    "$(sha256sum "$up/SHA256SUMS" | cut -d' ' -f1)" >"$WORK/ship.out" 2>&1
}
ship r-1 || bad "first foreign-dir release"
echo note >"$FD/README.txt"
mkdir -p "$FD/someone-elses"; echo theirs >"$FD/someone-elses/file"
ln -s "$OUTSIDE" "$FD/link-out"
ln -s "$OUTSIDE/sub/data" "$FD/file-link"
: >"$FD/.current.tmp"
outside_before="$(snap "$OUTSIDE")"
ship r-2; rc=$?
check "switch with foreign entries succeeds"     '[[ $rc -eq 0 && "$(readlink "$FD/current")" == r-2 ]]'
check "old release removed, upload leftovers too" '[[ ! -e "$FD/r-1" && ! -e "$FD/.current.tmp" ]]'
check "foreign file survives"                    '[[ "$(cat "$FD/README.txt")" == note ]]'
check "foreign directory survives"               '[[ "$(cat "$FD/someone-elses/file")" == theirs ]]'
check "symlinks inside left, targets intact"     '[[ -L "$FD/link-out" && -L "$FD/file-link" && "$(snap "$OUTSIDE")" == "$outside_before" ]]'
check "each foreign entry reported"              'for n in README.txt someone-elses link-out file-link; do grep -qx "downloads: left untouched: $n" "$WORK/ship.out" || exit 1; done'
check "marker and current kept"                  '[[ -f "$FD/.openpairing-downloads" && -L "$FD/current" ]]'
# A stale .new-* that is a symlink out: prepare removes the link, not its target.
ln -s "$OUTSIDE" "$FD/.new-evil"
bash "$REMOTE_SH" prepare "$FD" r-3 1 0 >/dev/null 2>&1; rc=$?
check "stale .new-* symlink: link removed, target intact" '[[ $rc -eq 0 && ! -L "$FD/.new-evil" && "$(snap "$OUTSIDE")" == "$outside_before" ]]'
bash "$REMOTE_SH" discard "$FD" r-3
# An upload holding a symlink is refused (chmod / sha256sum would follow it).
up="$(bash "$REMOTE_SH" prepare "$FD" r-4 1 0)"
ln -s "$OUTSIDE/sub/data" "$up/openpairing-bin"
(cd "$up" && sha256sum openpairing-bin >SHA256SUMS); echo '{}' >"$up/manifest.json"
chmod 0600 "$OUTSIDE/sub/data"
bash "$REMOTE_SH" commit "$FD" r-4 "$(sha256sum "$up/manifest.json" | cut -d' ' -f1)" "$(sha256sum "$up/SHA256SUMS" | cut -d' ' -f1)" >"$WORK/guard.out" 2>&1; rc=$?
check "upload with a symlink refused, not switched" '[[ $rc -eq 4 && "$(readlink "$FD/current")" == r-2 && "$(stat -c %a "$OUTSIDE/sub/data")" == 600 ]]'
bash "$REMOTE_SH" discard "$FD" r-4
check "discard removed it, target intact"        '[[ ! -e "$FD/.new-r-4" && -f "$OUTSIDE/sub/data" ]]'
# A file SHA256SUMS does not list would be served unchecked: refused.
up="$(bash "$REMOTE_SH" prepare "$FD" r-5 1 0)"
echo "bin r-5" >"$up/openpairing-bin"
(cd "$up" && sha256sum openpairing-bin >SHA256SUMS); echo '{}' >"$up/manifest.json"
echo "smuggled" >"$up/openpairing-bin.sig"
bash "$REMOTE_SH" commit "$FD" r-5 "$(sha256sum "$up/manifest.json" | cut -d' ' -f1)" "$(sha256sum "$up/SHA256SUMS" | cut -d' ' -f1)" >"$WORK/guard.out" 2>&1; rc=$?
check "a file SHA256SUMS does not list: refused, not switched" '[[ $rc -eq 4 && "$(readlink "$FD/current")" == r-2 ]] && grep -q "SHA256SUMS does not list" "$WORK/guard.out"'
bash "$REMOTE_SH" discard "$FD" r-5

echo "12. --rollback says the downloads stay (finding 45)"
: >"$FAKE_LOG"
printf 'PREV_REMOTE_SHA=abc1234\nROLLBACK_TAG=img:rollback-x\nOFFLINE_RELEASE=0.1.0-bbbbbbb-20261217T000000Z\n' >"$WORK/state"
T_MODE=rollback run_steps rollback main
rm -f "$WORK/deploy.lock"
check "notice names the release that stays served" 'grep -q "NOT rolled back: /download keeps offering 0.1.0-bbbbbbb-20261217T000000Z" "$WORK/rollback.out"'
check "and how to bring it in line"              'grep -q "deploy the wanted commit again" "$WORK/rollback.out" && grep -q "rm .*/downloads/current" "$WORK/rollback.out"'
# (The confirmation prompt repeats it, but `read -p` prints only on a
# terminal; the notice above is logged right before it.)
check "declined: nothing ran remotely"           '[[ $RC -eq 1 && ! -s "$FAKE_LOG" ]] && grep -q "Cancelled rollback" "$WORK/rollback.out"'
printf 'PREV_REMOTE_SHA=abc1234\nROLLBACK_TAG=img:rollback-x\n' >"$WORK/state"
T_MODE=rollback run_steps rollback2 main
rm -f "$WORK/deploy.lock"
check "no switch in this deploy: says so"        'grep -q "this deploy did not switch them" "$WORK/rollback2.out"'

echo ""
echo "deploy-offline-downloads: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
