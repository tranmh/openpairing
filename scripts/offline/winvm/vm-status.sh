#!/usr/bin/env bash
# Show the VM state.  exit 0 = running and SSH answers, 1 = running but no SSH, 3 = stopped.
set -uo pipefail
source "$(dirname "$0")/vm-common.sh"
echo "data:    $VM_DATA"
echo "base:    $VM_BASE ($( [[ -f $VM_BASE ]] && du -h "$VM_BASE" | cut -f1 || echo missing))"
if exp="$(vm_base_expiry 2>/dev/null)"; then echo "expires: $exp ($(vm_days_left "$exp") days)"; fi
if ! vm_running; then
  echo "state:   stopped"
  others="$(vm_any_qemu | tr '\n' ' ')"
  [[ -z "${others// /}" ]] || echo "note:    another openpairing test VM runs from another data directory (pid $others)"
  exit 3
fi
echo "state:   running (pid $(vm_pid), up $(ps -o etime= -p "$(vm_pid)" | tr -d ' '))"
echo "overlay: $VM_OVERLAY ($(du -h "$VM_OVERLAY" 2>/dev/null | cut -f1))"
echo "ssh:     127.0.0.1:$VM_SSH_PORT (user $VM_USER)   vnc: 127.0.0.1:$((5900 + VM_VNC_DISPLAY))"
echo "app:     127.0.0.1:$VM_APP_HOST_PORT-$((VM_APP_HOST_PORT + VM_APP_PORT_COUNT - 1)) -> guest $VM_APP_GUEST_PORT-$((VM_APP_GUEST_PORT + VM_APP_PORT_COUNT - 1))"
if vm_ssh_ready; then echo "ssh:     answers"; exit 0; else echo "ssh:     not answering"; exit 1; fi
