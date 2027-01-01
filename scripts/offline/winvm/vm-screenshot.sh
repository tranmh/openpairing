#!/usr/bin/env bash
# Save a PNG screenshot of the running VM's screen (debugging): ./vm-screenshot.sh [out.png]
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
out="$(realpath -m "${1:-$VM_RUN/screen.png}")"
vm_running || die "VM not running"
r="$(vm_qmp "{\"execute\":\"screendump\",\"arguments\":{\"filename\":\"$out\",\"format\":\"png\"}}")"
[[ "$r" == *'"return"'* ]] || die "screendump failed: $r"
echo "$out"
