#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Proof of scripts/bootstrap-deploy.sh's decisions and of the Windows test VM scripts'
# pure parts (scripts/offline/winvm/vm-common.sh), without root, network or a VM:
#
#   bash scripts/__tests__/bootstrap-deploy.test.sh
#
# Cases: tool → package mapping and the apt line, the Node version parse, node_modules against
# package-lock.json, what to do about
# the VM in every state (vm_plan), the disk it needs, the evaluation end from base-info.txt /
# base-expires / the image date, days left, the data directory default (XDG, override),
# vm-check.sh on an empty data directory, fetch-iso.sh refusing a download without the
# licence flag, --check refusing the flags that change things, and the guard that no
# committed file names a /home/<user> path.
# (Run by scripts/__tests__/bootstrap-deploy.test.ts inside `npm test`.)
# ──────────────────────────────────────────────────────────
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/bootstrap-deploy-test.XXXXXX")"
trap 'find "$WORK" -depth -delete 2>/dev/null || true' EXIT

# shellcheck source=scripts/bootstrap-deploy.sh
source "$ROOT/scripts/bootstrap-deploy.sh"   # defines, runs nothing
set +e                                          # (it sets -e for itself)
# (after it: it has an ok() of its own)

PASS=0
FAIL=0
ok()  { PASS=$((PASS + 1)); echo "  ok   $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  FAIL $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
eq() { if [[ "$2" == "$3" ]]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }


echo "1. packages"
eq "bwrap -> bubblewrap"               "$(pkg_for_tool bwrap)" bubblewrap
eq "xz -> xz-utils"                    "$(pkg_for_tool xz)" xz-utils
eq "scp -> openssh-client"             "$(pkg_for_tool scp)" openssh-client
eq "qemu-system-x86_64 -> qemu-system-x86" "$(pkg_for_tool qemu-system-x86_64)" qemu-system-x86
eq "qemu-img -> qemu-utils"            "$(pkg_for_tool qemu-img)" qemu-utils
check "unknown tool -> no package"     '! pkg_for_tool no-such-tool >/dev/null'
eq "apt line: deduplicated, sorted"    "$(apt_install_line pigz bubblewrap pigz curl)" "sudo apt-get install -y bubblewrap curl pigz"
eq "apt line: nothing -> empty"        "$(apt_install_line)" ""
# Every host tool the VM scripts need has a package (vm-check.sh names them).
vm_pkgs_ok=1
for entry in $(OPENPAIRING_WINVM_DIR="$WORK/x" bash -c 'source "$1"; printf "%s\n" "${VM_TOOLS[@]}"' _ "$ROOT/scripts/offline/winvm/vm-common.sh"); do
  [[ "$(pkg_for_tool "${entry%%:*}")" == "${entry#*:}" ]] || { vm_pkgs_ok=0; echo "    ${entry%%:*}: $(pkg_for_tool "${entry%%:*}") vs ${entry#*:}"; }
done
check "VM_TOOLS and pkg_for_tool agree" '[[ $vm_pkgs_ok == 1 ]]'

echo "2. node version"
eq "v22.22.1 -> 22"   "$(node_major v22.22.1)" 22
eq "24.0.0 -> 24"     "$(node_major 24.0.0)" 24
eq "garbage -> 0"     "$(node_major banana)" 0
eq "empty -> 0"       "$(node_major "")" 0

echo "2b. node_modules against package-lock.json (content, not file dates)"
N="$WORK/nm"
mkdir -p "$N/node_modules"
lockjson() { printf '{"packages":{"":{},"node_modules/a":{"version":"1.0.0"},"node_modules/win-only":{"version":"2.0.0","optional":true}%s}}' "${1:-}"; }
lockjson >"$N/package-lock.json"
printf '{"packages":{"node_modules/a":{"version":"1.0.0"}}}' >"$N/node_modules/.package-lock.json"
touch -d '2020-01-01' "$N/node_modules/.package-lock.json"
eq "same versions: no mismatch (an older install record does not matter)" "$(node_modules_mismatch "$N")" ""
printf '{"packages":{"node_modules/a":{"version":"0.9.0"}}}' >"$N/node_modules/.package-lock.json"
eq "other version: named"            "$(node_modules_mismatch "$N")" "a 0.9.0 installed, 1.0.0 locked"
lockjson ',"node_modules/b":{"version":"3.0.0"}' >"$N/package-lock.json"
printf '{"packages":{"node_modules/a":{"version":"1.0.0"}}}' >"$N/node_modules/.package-lock.json"
eq "locked, not installed: named"    "$(node_modules_mismatch "$N")" "b not installed"
rm -f "$N/node_modules/.package-lock.json"
eq "no install record: named"        "$(node_modules_mismatch "$N")" "no npm install record"

echo "3. what to do about the VM (vm_plan has_base days has_iso iso accept adopt rebuild)"
plan() { vm_plan "$@" | tr '\n' ' ' | sed 's/ $//'; }
eq "base, 88 days left: ready"                     "$(plan 1 88 1 "" 0 "" 0)" "ready"
eq "base, unknown end: ready"                      "$(plan 1 "" 0 "" 0 "" 0)" "ready"
eq "base expired: offer the rebuild"               "$(plan 1 -3 1 "" 0 "" 0)" "offer-rebuild"
eq "base expired, --rebuild-vm, ISO there: rebuild" "$(plan 1 -3 1 "" 0 "" 1)" "rebuild"
eq "--rebuild-vm without ISO, no licence: ask"     "$(plan 1 10 0 "" 0 "" 1)" "need-licence rebuild"
eq "nothing, no licence: ask for it, then build"   "$(plan 0 "" 0 "" 0 "" 0)" "need-licence build"
eq "nothing, licence accepted: download, build"    "$(plan 0 "" 0 "" 1 "" 0)" "iso-download build"
eq "nothing, --iso: link it, build"                "$(plan 0 "" 0 /x.iso 0 "" 0)" "iso-link build"
eq "--iso wins over the licence flag"              "$(plan 0 "" 0 /x.iso 1 "" 0)" "iso-link build"
eq "ISO there already: just build"                 "$(plan 0 "" 1 "" 0 "" 0)" "build"
eq "--adopt-vm first, whatever else"               "$(plan 0 "" 0 "" 1 /old 1)" "adopt"
eq "disk: with download"   "$(vm_disk_needed_gib 1)" 32
eq "disk: ISO at hand"     "$(vm_disk_needed_gib 0)" 24

echo "4. evaluation end and data directory (vm-common.sh)"
D="$WORK/data"
mkdir -p "$D/images"
vmc() { OPENPAIRING_WINVM_DIR="$D" bash -c 'source "$1"; shift; "$@"' _ "$ROOT/scripts/offline/winvm/vm-common.sh" "$@"; }
printf 'edition: x\nWindows(R), EnterpriseEval edition:\n    Timebased activation will expire 3/16/2027 1:48:56 PM\n' >"$D/base-info.txt"
eq "end from base-info.txt (slmgr /xpr)"   "$(vmc vm_expiry_from_info "$D/base-info.txt")" 2027-03-16
eq "vm_base_expiry falls back to base-info" "$(vmc vm_base_expiry)" 2027-03-16
echo 2027-01-02 >"$D/base-expires"
eq "base-expires wins"                      "$(vmc vm_base_expiry)" 2027-01-02
rm -f "$D/base-expires" "$D/base-info.txt"
check "no base, no info: unknown"           '! vmc vm_base_expiry >/dev/null 2>&1'
: >"$D/images/base.qcow2"; touch -d 2026-12-16T12:00:00Z "$D/images/base.qcow2"
eq "only the image: its date + 90 days"     "$(vmc vm_base_expiry)" 2027-03-16
eq "days left"                              "$(vmc vm_days_left 2027-03-16 2026-12-18)" 88
eq "days left: past is negative"            "$(vmc vm_days_left 2026-12-01 2026-12-18)" -17
eq "default data dir: XDG_DATA_HOME"        "$(env -u OPENPAIRING_WINVM_DIR XDG_DATA_HOME=/xdg bash -c 'source "$1"; echo "$VM_DATA"' _ "$ROOT/scripts/offline/winvm/vm-common.sh")" /xdg/openpairing-winvm
eq "default data dir: relative XDG ignored" "$(env -u OPENPAIRING_WINVM_DIR XDG_DATA_HOME=rel HOME=/h bash -c 'source "$1"; echo "$VM_DATA"' _ "$ROOT/scripts/offline/winvm/vm-common.sh")" /h/.local/share/openpairing-winvm
eq "OPENPAIRING_WINVM_DIR overrides"        "$(OPENPAIRING_WINVM_DIR=/o bash -c 'source "$1"; echo "$VM_DATA $VM_BASE $VM_KEY"' _ "$ROOT/scripts/offline/winvm/vm-common.sh")" "/o /o/images/base.qcow2 /o/id_ed25519"
eq "vm-check.sh --data-dir"                 "$(OPENPAIRING_WINVM_DIR=/o "$ROOT/scripts/offline/winvm/vm-check.sh" --data-dir)" /o

echo "5. scripts on an empty data directory"
E="$WORK/empty"
out="$(OPENPAIRING_WINVM_DIR="$E" "$ROOT/scripts/offline/winvm/vm-check.sh" 2>&1)"; rc=$?
check "vm-check: not ready (exit 1)"        '[[ $rc -eq 1 ]]'
check "… names the missing base and the bootstrap" 'grep -q "no base image in $E/images" <<<"$out" && grep -q "bootstrap-deploy.sh" <<<"$out"'
check "… created nothing"                   '[[ ! -e "$E" ]]'
out="$(OPENPAIRING_WINVM_DIR="$E" "$ROOT/scripts/offline/winvm/fetch-iso.sh" 2>&1)"; rc=$?
check "fetch-iso without licence flag: refused" '[[ $rc -ne 0 ]] && grep -q "accept-windows-eval-licence" <<<"$out"'
check "… and downloaded nothing"            '[[ ! -e "$E/downloads" && ! -e "$E/win11-eval.iso" ]]'
echo "not an iso" >"$WORK/fake.iso"
out="$(OPENPAIRING_WINVM_DIR="$E" "$ROOT/scripts/offline/winvm/fetch-iso.sh" --iso "$WORK/fake.iso" 2>&1)"; rc=$?
check "fetch-iso --iso with a wrong hash: refused, says why" '[[ $rc -ne 0 ]] && grep -q "pinned SHA-256" <<<"$out" && grep -q "Microsoft replaces" <<<"$out"'
check "… no link made"                      '[[ ! -e "$E/win11-eval.iso" && ! -L "$E/win11-eval.iso" ]]'
out="$(OPENPAIRING_WINVM_DIR="$E" "$ROOT/scripts/offline/winvm/vm-start.sh" 2>&1)"; rc=$?
check "vm-start without a base: refused"    '[[ $rc -ne 0 ]] && grep -q "no base image" <<<"$out"'
out="$("$ROOT/scripts/bootstrap-deploy.sh" --check --iso /x 2>&1)"; rc=$?
check "--check refuses --iso (changes nothing)" '[[ $rc -eq 2 ]]'
out="$("$ROOT/scripts/bootstrap-deploy.sh" --check --adopt-vm /x 2>&1)"; rc=$?
check "--check refuses --adopt-vm"          '[[ $rc -eq 2 ]]'

echo "5b. code signing (check_signing, scripts/offline/sign-setup.sh)"
eq "osslsigncode -> osslsigncode"      "$(pkg_for_tool osslsigncode)" osslsigncode
eq "openssl -> openssl"                "$(pkg_for_tool openssl)" openssl
if have openssl && have osslsigncode; then
  SD="$WORK/signing"
  out="$(FAILS=0; SIGN_TODO=0; OPENPAIRING_SIGN_DIR="$SD" check_signing; echo "FAILS=$FAILS SIGN_TODO=$SIGN_TODO")"
  check "no key pair: missing, the bootstrap runs sign-setup.sh" 'grep -q "MISSING.*code-signing key pair" <<<"$out" && grep -q "FAILS=1 SIGN_TODO=1" <<<"$out"'
  check "… --check created nothing"      '[[ ! -e "$SD" ]]'
  OPENPAIRING_SIGN_DIR="$SD" "$ROOT/scripts/offline/sign-setup.sh" >/dev/null 2>&1
  out="$(FAILS=0; SIGN_TODO=0; OPENPAIRING_SIGN_DIR="$SD" check_signing; echo "FAILS=$FAILS SIGN_TODO=$SIGN_TODO")"
  check "with the key pair: ok, its fingerprint" 'grep -q "ok.*key pair in $SD, certificate [0-9A-F:]\{95\}" <<<"$out" && grep -q "FAILS=0 SIGN_TODO=0" <<<"$out"'
  chmod 644 "$SD/codesign.key"
  out="$(FAILS=0; SIGN_TODO=0; OPENPAIRING_SIGN_DIR="$SD" check_signing; echo "FAILS=$FAILS")"
  check "a key readable by others: missing, says the mode" 'grep -q "MISSING.*mode 644, expected 600" <<<"$out" && grep -q "FAILS=1" <<<"$out"'
else
  echo "  skip key-pair cases: openssl / osslsigncode not installed"
fi
# main's scope, the other sections stubbed (fast: no Chromium launch, no docker).
scope() { (check_system() { :; }; check_repo() { :; }; check_user() { :; }; check_vm() { :; }
           check_signing() { echo SIGNING-CHECKED; }; main --check "$@" 2>&1); }
check "--check checks signing by default"            'grep -q SIGNING-CHECKED <<<"$(scope)"'
check "--no-signing leaves it out"                  'out="$(scope --no-signing)"; ! grep -q SIGNING-CHECKED <<<"$out"'
check "--no-offline-binaries leaves signing out too"  '! grep -q SIGNING-CHECKED <<<"$(scope --no-offline-binaries)"'

echo "6. no /home/<user> path in a committed file"
# Code in the repository, state outside it: a path like /home/<name>/… only works on one PC.
# (Test data such as /home/a — one letter — is fine.)
hits="$(git -C "$ROOT" grep --untracked -nIE '/home/[A-Za-z0-9_.-]{2,}/' -- . ':(exclude)scripts/__tests__/bootstrap-deploy.test.sh' 2>/dev/null || true)"
check "none found" '[[ -z "$hits" ]]'
[[ -z "$hits" ]] || sed 's/^/      /' <<<"$hits" | cut -c1-160

echo
echo "bootstrap-deploy: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
