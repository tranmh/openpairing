#!/usr/bin/env bash
# Boot a throwaway Windows from the clean base: fresh qcow2 overlay, wait until SSH answers.
#   ./vm-start.sh            exit 0 = SSH ready; prints "ready <seconds>" on stdout
# Fails (non-zero) if a VM is already running or the lock is held. Env: VM_MEM, VM_CPUS,
# VM_BOOT_TIMEOUT, VM_SSH_PORT, VM_APP_HOST_PORT (see vm-common.sh).
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"

[[ -f "$VM_BASE" && -f "$VM_BASE_VARS" ]] || die "no base image in $VM_IMAGES; see ./vm-check.sh (scripts/bootstrap-deploy.sh builds or adopts one)"
[[ -f "$VM_KEY" ]] || die "no SSH key $VM_KEY (it belongs to the base image; see ./vm-check.sh)"
vm_lock
vm_running && die "a VM is already running (pid $(vm_pid)); stop it with ./vm-stop.sh"
others="$(vm_any_qemu | tr '\n' ' ')"
[[ -z "${others// /}" ]] || die "another openpairing test VM is running (pid $others, another data directory?): one VM at a time"
if exp="$(vm_base_expiry)" && (( $(vm_days_left "$exp") < 0 )); then
  log "WARNING: the Windows evaluation of the base expired on $exp (it shuts down by itself): rebuild it (scripts/bootstrap-deploy.sh --rebuild-vm)"
fi
for p in "$VM_SSH_PORT" $(seq "$VM_APP_HOST_PORT" $((VM_APP_HOST_PORT + VM_APP_PORT_COUNT - 1))); do
  ss -Hltn "sport = :$p" | grep -q . && die "host port $p is already in use"
done

rm -rf "$VM_RUN"; mkdir -p "$VM_RUN"
qemu-img create -q -f qcow2 -F qcow2 -b "$VM_BASE" "$VM_OVERLAY"
cp "$VM_BASE_VARS" "$VM_VARS"; chmod 644 "$VM_VARS"

mapfile -t args < <(vm_qemu_args "$VM_OVERLAY" "$VM_VARS")
start=$(date +%s)
qemu-system-x86_64 "${args[@]}" 9>&- || { rm -rf "$VM_RUN"; die "QEMU failed to start"; }
log "booting (pid $(vm_pid)); waiting for SSH on 127.0.0.1:$VM_SSH_PORT"
if ! vm_wait_ssh "$VM_BOOT_TIMEOUT"; then
  vm_running && kill "$(vm_pid)" 2>/dev/null || true
  vm_wait_exit 20 || kill -9 "$(vm_pid)" 2>/dev/null || true
  rm -rf "$VM_RUN"
  die "boot failed"
fi
# SSH answers a little before the auto-logon desktop exists: wait for explorer.exe too.
deadline=$(( $(date +%s) + 120 ))
until ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" 'if (Get-Process explorer -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }' </dev/null >/dev/null 2>&1; do
  (( $(date +%s) < deadline )) || die "SSH is up but no desktop session (explorer.exe) after 120 s"
  sleep 2
done
echo "ready $(( $(date +%s) - start ))"
