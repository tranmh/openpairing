#!/usr/bin/env bash
# Build the clean Windows base image from scratch (unattended), ~25 min.
#   ./build-base.sh           build images/base.qcow2 in the data directory (refuses if it exists)
#   ./build-base.sh --force   replace an existing base image (the old one stays until the end)
# Needs: the ISO (./fetch-iso.sh), QEMU/KVM/OVMF (./vm-check.sh lists what is missing).
# credentials + id_ed25519 in the data directory are reused, or generated here (chmod 600).
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"

FORCE=0; [[ "${1:-}" == "--force" ]] && FORCE=1
INSTALL_TIMEOUT="${INSTALL_TIMEOUT:-5400}"   # 90 min until SSH answers and setup is done
BUILD_DIR="$VM_DATA/build"
BUILD_DISK="$VM_IMAGES/base-build.qcow2"
BUILD_VARS="$VM_IMAGES/base-build-OVMF_VARS.fd"
STICK="$BUILD_DIR/stick"                     # answer-file "USB stick" (QEMU vvfat of this dir)
NEED_DISK_GIB="${NEED_DISK_GIB:-24}"         # base ~17 GiB, plus room while it grows

vm_lock
vm_running && die "a VM is running; stop it with ./vm-stop.sh first"
others="$(vm_any_qemu | tr '\n' ' ')"
[[ -z "${others// /}" ]] || die "another openpairing test VM is running (pid $others, another data directory?): one VM at a time"
[[ -f "$VM_BASE" && $FORCE == 0 ]] && die "$VM_BASE exists; use --force to rebuild it"
[[ -f "$VM_ISO" ]] || die "missing $VM_ISO: get it with $VM_SCRIPTS/fetch-iso.sh (see README.md)"
command -v qemu-system-x86_64 >/dev/null || die "qemu-system-x86_64 missing (sudo apt-get install qemu-system-x86)"
command -v qemu-img >/dev/null || die "qemu-img missing (sudo apt-get install qemu-utils)"
[[ -f "$VM_OVMF_CODE" && -f "$VM_OVMF_VARS_TEMPLATE" ]] || die "OVMF missing: $VM_OVMF_CODE (sudo apt-get install ovmf)"
[[ -r /dev/kvm && -w /dev/kvm ]] || die "/dev/kvm not usable (sudo usermod -aG kvm $(id -un), log in again)"

mkdir -p "$VM_IMAGES"
free_gib=$(( $(df --output=avail -k "$VM_IMAGES" | tail -1) / 1024 / 1024 ))
(( free_gib >= NEED_DISK_GIB )) || die "only $free_gib GiB free in $VM_IMAGES, the build needs $NEED_DISK_GIB GiB"
avail_mib=$(( $(awk '/MemAvailable/ {print $2}' /proc/meminfo) / 1024 ))
(( avail_mib >= VM_MEM + 2048 )) || die "only $avail_mib MiB of memory available; the VM takes $VM_MEM MiB (+2 GiB headroom)"

log "checking ISO SHA-256 (a minute)"
if ! echo "$VM_ISO_SHA256  $VM_ISO" | sha256sum -c --status; then
  die "the ISO's SHA-256 is not the pinned $VM_ISO_SHA256.
  Microsoft replaces the evaluation ISO now and then. If this file comes from Microsoft's
  Evaluation Center and its hash is the one Microsoft publishes for 'Enterprise Eval x64 EN-US',
  build with it:  VM_ISO_SHA256=\$(sha256sum '$VM_ISO' | cut -d' ' -f1) $0 ${*:-}
  and update the pin in scripts/offline/winvm/vm-common.sh (and README.md) in a commit."
fi

umask 077
if [[ ! -f "$VM_CREDENTIALS" ]]; then
  pw="Op$(python3 -c 'import secrets,string;a=string.ascii_letters+string.digits;print("".join(secrets.choice(a) for _ in range(18)))')!7"
  printf 'WIN_USER=opadmin\nWIN_PASS=%s\n' "$pw" > "$VM_CREDENTIALS"
  log "generated new credentials in $VM_CREDENTIALS"
fi
[[ -f "$VM_KEY" ]] || { ssh-keygen -q -t ed25519 -N '' -C openpairing-winvm -f "$VM_KEY"; log "generated SSH key $VM_KEY"; }
WIN_USER="$(sed -n 's/^WIN_USER=//p' "$VM_CREDENTIALS")"
WIN_PASS="$(sed -n 's/^WIN_PASS=//p' "$VM_CREDENTIALS")"
VM_USER="$WIN_USER"

MSI="$VM_DOWNLOADS/OpenSSH-Win64.msi"
MSI_URL="https://github.com/PowerShell/Win32-OpenSSH/releases/download/10.4.0.0p1-Preview/OpenSSH-Win64-v10.4.0.0.msi"
MSI_SHA256="788d8643464a01eb63640a2fd746f9ed23d106b5a901a35f88dc8cd40e446ac9"
if [[ ! -f "$MSI" ]]; then mkdir -p "$VM_DOWNLOADS"; curl -fsSL -o "$MSI.part" "$MSI_URL"; mv -f "$MSI.part" "$MSI"; fi
echo "$MSI_SHA256  $MSI" | sha256sum -c --status || die "OpenSSH MSI SHA-256 mismatch ($MSI)"

log "preparing the answer-file stick"
rm -rf "$BUILD_DIR"; mkdir -p "$STICK"
sed -e "s|@WIN_USER@|$WIN_USER|g" -e "s|@WIN_PASS@|$WIN_PASS|g" \
  "$VM_SCRIPTS/unattend/autounattend.xml.in" > "$STICK/autounattend.xml"
cp "$VM_SCRIPTS/unattend/op-setup.ps1" "$STICK/op-setup.ps1"
cp "$VM_KEY.pub" "$STICK/authorized_key.pub"
cp "$VM_CREDENTIALS" "$STICK/credentials.txt"
cp "$MSI" "$STICK/OpenSSH-Win64.msi"
umask 022

cleanup() {
  local rc=$?
  if vm_running; then log "build aborted: killing QEMU"; kill "$(vm_pid)" 2>/dev/null || true; fi
  rm -rf "$BUILD_DIR" "$VM_RUN"
  rm -f "$BUILD_DISK" "$BUILD_VARS"
  exit $rc
}
trap cleanup EXIT

mkdir -p "$VM_RUN"
rm -f "$BUILD_DISK" "$BUILD_VARS"
qemu-img create -q -f qcow2 "$BUILD_DISK" 64G
cp "$VM_OVMF_VARS_TEMPLATE" "$BUILD_VARS"

mapfile -t args < <(vm_qemu_args "$BUILD_DISK" "$BUILD_VARS")
args+=(-drive "if=none,id=cd0,media=cdrom,readonly=on,file=$VM_ISO" -device ide-cd,drive=cd0,bus=ide.1,bootindex=0
       -drive "if=none,id=stick,format=raw,readonly=on,file=fat:$STICK" -device usb-storage,bus=xhci.0,drive=stick,removable=on)
start=$(date +%s)
log "booting the installer (VNC 127.0.0.1:$((5900 + VM_VNC_DISPLAY)) to watch)"
qemu-system-x86_64 "${args[@]}" 9>&-

# UEFI shows "Press any key to boot from CD or DVD" for a few seconds: press space for 20 s
# (WinPE needs longer than that to show Setup, whose Cancel button a later space would hit),
# then Alt+N to dismiss a "quit Setup?" dialog should a late key have opened one.
for _ in $(seq 1 20); do
  vm_qmp '{"execute":"send-key","arguments":{"keys":[{"type":"qcode","data":"spc"}]}}' >/dev/null 2>&1 || true
  sleep 1
done
sleep 30
vm_qmp '{"execute":"send-key","arguments":{"keys":[{"type":"qcode","data":"alt"},{"type":"qcode","data":"n"}]}}' >/dev/null 2>&1 || true

log "installing; waiting for SSH and the setup marker (timeout $INSTALL_TIMEOUT s)"
deadline=$(( start + INSTALL_TIMEOUT ))
while :; do
  vm_running || die "QEMU exited during the install"
  (( $(date +%s) < deadline )) || die "install did not finish in time (see VNC)"
  # shellcheck disable=SC2046
  if vm_ssh_ready && ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" 'if (Test-Path C:\op-setup\done.txt) { exit 0 } else { exit 1 }' </dev/null >/dev/null 2>&1; then
    break
  fi
  sleep 15
done
log "SSH up and setup done after $(( $(date +%s) - start )) s"

# shellcheck disable=SC2046,SC2016
ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" '
  $os = Get-CimInstance Win32_OperatingSystem
  "edition: {0} build {1}.{2}" -f $os.Caption, $os.BuildNumber, (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion").UBR
  cscript //nologo C:\Windows\System32\slmgr.vbs /xpr
  Get-Content C:\op-setup\op-setup.log
  Remove-Item C:\op-setup\done.txt -Force
  # current Defender signatures in the base, so runs do not each download them
  Update-MpSignature -ErrorAction Continue
  $s = Get-MpComputerStatus
  "defender: AV={0} realtime={1} tamper={2} signatures={3}" -f $s.AntivirusEnabled, $s.RealTimeProtectionEnabled, $s.IsTamperProtected, $s.AntivirusSignatureVersion
' </dev/null | tee "$BUILD_DIR/base-info.txt" || true

# settle: let first-boot tasks (Defender scan, servicing, store installs) finish
log "letting the first-boot work settle for ${SETTLE_SECONDS:-300} s"
sleep "${SETTLE_SECONDS:-300}"

log "shutting down"
vm_shutdown || die "Windows did not shut down cleanly; base not saved"

# The evaluation's end: what slmgr said, else 90 days from today.
expires="$(vm_expiry_from_info "$BUILD_DIR/base-info.txt" || date -u -d '+90 days' +%F)"
[[ -f "$VM_BASE" ]] && chmod u+w "$VM_BASE" "$VM_BASE_VARS" 2>/dev/null
mv -f "$BUILD_DISK" "$VM_BASE"
mv -f "$BUILD_VARS" "$VM_BASE_VARS"
chmod 444 "$VM_BASE" "$VM_BASE_VARS"
mv -f "$BUILD_DIR/base-info.txt" "$VM_BASE_INFO"
echo "$expires" > "$VM_BASE_EXPIRES"
date -u +%FT%TZ > "$VM_DATA/base-built-at"
log "base image ready: $VM_BASE ($(du -h "$VM_BASE" | cut -f1)), evaluation until $expires, total $(( $(date +%s) - start )) s"
