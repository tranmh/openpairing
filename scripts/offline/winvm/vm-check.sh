#!/usr/bin/env bash
# Is the Windows test VM usable on this PC? Read-only: changes nothing, starts nothing.
#   ./vm-check.sh             one line per item; exit 0 = ready to start, 1 = not
#   ./vm-check.sh --data-dir  print the data directory and exit
# Not ready: a host tool / OVMF / KVM missing, no base image, no credentials or key, or an
# expired evaluation. Each problem names its fix (scripts/bootstrap-deploy.sh).
set -uo pipefail
source "$(dirname "$0")/vm-common.sh"

if [[ "${1:-}" == "--data-dir" ]]; then echo "$VM_DATA"; exit 0; fi

BOOTSTRAP="./scripts/bootstrap-deploy.sh"
problems=0
ok()      { echo "  ok       $1"; }
problem() { echo "  MISSING  $1"; echo "           -> $2"; problems=$((problems + 1)); }
warn()    { echo "  warning  $1"; echo "           -> $2"; }

echo "Windows test VM (data directory $VM_DATA)"
missing_pkgs=()
for entry in "${VM_TOOLS[@]}"; do
  tool="${entry%%:*}" pkg="${entry#*:}"
  command -v "$tool" >/dev/null 2>&1 || missing_pkgs+=("$pkg")
done
if [[ ! -f "$VM_OVMF_CODE" || ! -f "$VM_OVMF_VARS_TEMPLATE" ]]; then missing_pkgs+=("ovmf"); fi
if [[ ${#missing_pkgs[@]} -eq 0 ]]; then
  ok "host tools (QEMU, qemu-img, OVMF, ssh, python3, …)"
else
  mapfile -t missing_pkgs < <(printf '%s\n' "${missing_pkgs[@]}" | sort -u)
  problem "host packages: ${missing_pkgs[*]}" "sudo apt-get install ${missing_pkgs[*]}   (or: $BOOTSTRAP)"
fi

if [[ ! -e /dev/kvm ]]; then
  problem "/dev/kvm does not exist (no hardware virtualization)" "enable VT-x / AMD-V in the firmware settings (a VM host needs nested virtualization)"
elif [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  problem "/dev/kvm is not usable by $(id -un)" "sudo usermod -aG kvm $(id -un), then log out and back in"
else
  ok "/dev/kvm"
fi

if [[ -f "$VM_BASE" && -f "$VM_BASE_VARS" ]]; then
  ok "base image $VM_BASE ($(du -h "$VM_BASE" 2>/dev/null | cut -f1))"
  if expiry="$(vm_base_expiry)"; then
    left="$(vm_days_left "$expiry")"
    if (( left < 0 )); then
      problem "the Windows evaluation of the base image expired on $expiry" "rebuild it (~25 min): $BOOTSTRAP --rebuild-vm"
    elif (( left <= 14 )); then
      warn "the Windows evaluation of the base image ends on $expiry ($left days)" "rebuild it before then: $BOOTSTRAP --rebuild-vm"
    else
      ok "evaluation until $expiry ($left days)"
    fi
  else
    warn "the evaluation end of the base image is unknown" "Windows evaluations run 90 days from the build; rebuild when in doubt"
  fi
else
  problem "no base image in $VM_IMAGES" "build it (Windows ISO ~7.7 GiB + ~25 min, unattended): $BOOTSTRAP   (an existing VM directory: --adopt-vm <dir>)"
fi

if [[ -f "$VM_CREDENTIALS" && -f "$VM_KEY" ]]; then
  ok "credentials and SSH key"
elif [[ -f "$VM_BASE" ]]; then
  problem "credentials / SSH key missing in $VM_DATA (the base image was built with them)" "copy them back from where the base was built, or rebuild: $BOOTSTRAP --rebuild-vm"
fi

if (( problems > 0 )); then echo "  => not ready ($problems problem(s))"; exit 1; fi
echo "  => ready"
exit 0
