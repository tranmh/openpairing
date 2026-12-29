# shellcheck shell=bash
# Shared settings and helpers of the openpairing Windows test VM scripts. Sourced, not run.
# Everything can be overridden from the environment (e.g. VM_MEM=6144 ./vm-start.sh).
#
# Code and state are apart: these scripts live in the repository
# (scripts/offline/winvm/), everything they create or download lives in ONE data directory,
#   OPENPAIRING_WINVM_DIR, default ${XDG_DATA_HOME:-$HOME/.local/share}/openpairing-winvm
# (the ISO, the base image, the throwaway overlay of a run, the generated credentials and
# SSH key, the lock). This is the only definition of that default: scripts/deploy.sh,
# scripts/bootstrap-deploy.sh and e2e/binary/run-binary.sh all go through these scripts.

VM_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# vm_default_data_dir: the data directory when OPENPAIRING_WINVM_DIR is not set.
vm_default_data_dir() {
  local base="${XDG_DATA_HOME:-}"
  # XDG: a relative XDG_DATA_HOME is invalid and is ignored.
  [[ "$base" == /* ]] || base="$HOME/.local/share"
  echo "$base/openpairing-winvm"
}

VM_DATA="${OPENPAIRING_WINVM_DIR:-$(vm_default_data_dir)}"
VM_ISO="${VM_ISO:-$VM_DATA/win11-eval.iso}"
# Windows 11 Enterprise Evaluation 26H2 x64 en-US (build 26300.9457), as published by
# Microsoft's Evaluation Center. Microsoft replaces the ISO now and then: see README.md.
VM_ISO_SHA256="${VM_ISO_SHA256:-bc3f24086ebadc94489066b5ad78089e2cf5c3491e90e790bb81a2b199c10e38}"
VM_ISO_URL="${VM_ISO_URL:-https://go.microsoft.com/fwlink/?LinkId=2382600}"
VM_ISO_LICENCE_URL="https://www.microsoft.com/en-us/evalcenter/evaluate-windows-11-enterprise"
VM_IMAGES="$VM_DATA/images"
VM_BASE="$VM_IMAGES/base.qcow2"             # read-only clean Windows
VM_BASE_VARS="$VM_IMAGES/base-OVMF_VARS.fd" # read-only UEFI variables of the base
VM_BASE_INFO="$VM_DATA/base-info.txt"       # what build-base.sh read from the new Windows
VM_BASE_EXPIRES="$VM_DATA/base-expires"     # YYYY-MM-DD: end of the 90-day evaluation
VM_RUN="$VM_DATA/run"                       # state of the running VM (overlay, pid, sockets)
VM_OVERLAY="$VM_RUN/overlay.qcow2"
VM_VARS="$VM_RUN/OVMF_VARS.fd"
VM_PIDFILE="$VM_RUN/qemu.pid"
VM_QMP="$VM_RUN/qmp.sock"
VM_LOCK="$VM_DATA/.vm.lock"                 # flock: one VM (run or build) at a time
VM_KEY="$VM_DATA/id_ed25519"
VM_CREDENTIALS="$VM_DATA/credentials"
VM_DOWNLOADS="$VM_DATA/downloads"
VM_OVMF_CODE="${VM_OVMF_CODE:-/usr/share/OVMF/OVMF_CODE_4M.fd}"
VM_OVMF_VARS_TEMPLATE="${VM_OVMF_VARS_TEMPLATE:-/usr/share/OVMF/OVMF_VARS_4M.fd}"

VM_CPUS="${VM_CPUS:-4}"
VM_MEM="${VM_MEM:-4096}"                    # MiB
VM_SSH_PORT="${VM_SSH_PORT:-12222}"         # host 127.0.0.1:12222 -> guest 22
VM_APP_HOST_PORT="${VM_APP_HOST_PORT:-13000}" # host 127.0.0.1:13000.. -> guest 3000..
VM_APP_GUEST_PORT="${VM_APP_GUEST_PORT:-3000}"
VM_APP_PORT_COUNT="${VM_APP_PORT_COUNT:-5}" # forwards 3000-3004 -> 13000-13004
VM_VNC_DISPLAY="${VM_VNC_DISPLAY:-75}"      # VNC on 127.0.0.1:5975 (debugging only)
VM_BOOT_TIMEOUT="${VM_BOOT_TIMEOUT:-600}"   # seconds until SSH must answer
VM_SHUTDOWN_TIMEOUT="${VM_SHUTDOWN_TIMEOUT:-180}"
VM_USER="${VM_USER:-$(sed -n 's/^WIN_USER=//p' "$VM_CREDENTIALS" 2>/dev/null || true)}"
VM_USER="${VM_USER:-opadmin}"

# The host tools the scripts call (build and run), and the Debian / Ubuntu package of each.
# scripts/bootstrap-deploy.sh installs from this list.
VM_TOOLS=(
  "qemu-system-x86_64:qemu-system-x86"
  "qemu-img:qemu-utils"
  "python3:python3"
  "ssh:openssh-client"
  "scp:openssh-client"
  "ssh-keygen:openssh-client"
  "flock:util-linux"
  "ss:iproute2"
  "iconv:libc-bin"
  "sha256sum:coreutils"
  "curl:curl"
)

die() { echo "error: $*" >&2; exit 1; }
log() { echo "[$(date +%H:%M:%S)] $*" >&2; }

# ── Evaluation expiry ────────────────────────────────────────────────────────
# vm_expiry_from_info <base-info.txt>: the end of the evaluation (YYYY-MM-DD), from the
# line slmgr /xpr wrote during the build ("Timebased activation will expire 3/16/2027 …").
vm_expiry_from_info() {
  local line m d y
  line="$(grep -ao 'will expire [0-9]\{1,2\}/[0-9]\{1,2\}/[0-9]\{4\}' "$1" 2>/dev/null | head -1)" || true
  [[ -n "$line" ]] || return 1
  line="${line#will expire }"
  IFS=/ read -r m d y <<<"$line"
  printf '%04d-%02d-%02d\n' "$((10#$y))" "$((10#$m))" "$((10#$d))"
}

# vm_base_expiry: the base image's evaluation end (YYYY-MM-DD) — the recorded date, else
# the one in base-info.txt, else the base image's date + 90 days. Fails without a base.
vm_base_expiry() {
  local d
  if [[ -s "$VM_BASE_EXPIRES" ]]; then
    d="$(head -1 "$VM_BASE_EXPIRES")"
    [[ "$d" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && { echo "$d"; return 0; }
  fi
  vm_expiry_from_info "$VM_BASE_INFO" && return 0
  [[ -f "$VM_BASE" ]] || return 1
  date -u -d "@$(( $(stat -c %Y "$VM_BASE") + 90 * 86400 ))" +%F
}

# vm_days_left <YYYY-MM-DD> [today YYYY-MM-DD]: whole days until that date (negative = past).
vm_days_left() {
  local end today
  end="$(date -u -d "$1" +%s)" || return 1
  today="$(date -u -d "${2:-$(date -u +%F)}" +%s)" || return 1
  echo $(( (end - today) / 86400 ))
}

# ── The running VM ───────────────────────────────────────────────────────────
vm_ssh_opts() {
  printf '%s\n' -i "$VM_KEY" -p "$VM_SSH_PORT" \
    -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o ConnectTimeout=10 \
    -o ServerAliveInterval=15 -o ServerAliveCountMax=4
}

vm_pid() {
  [[ -f "$VM_PIDFILE" ]] || return 1
  local pid; pid="$(cat "$VM_PIDFILE" 2>/dev/null)" || return 1
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null && grep -q qemu "/proc/$pid/comm" 2>/dev/null || return 1
  echo "$pid"
}

vm_running() { vm_pid >/dev/null; }

# vm_any_qemu: pids of every openpairing test VM on this PC, of any data directory (QEMU runs
# with "-name openpairing-win"). One VM at a time: they share ports and the memory budget.
vm_any_qemu() { pgrep -u "$(id -u)" -f -- '-name openpairing-win' || true; }

# Take the VM lock for this process (fd 9). Fails at once if another script holds it.
vm_lock() {
  mkdir -p "$VM_DATA"
  exec 9>>"$VM_LOCK"
  flock -n 9 || die "the VM is busy (another vm-*.sh or build-base.sh holds $VM_LOCK)"
}

# One QMP command (JSON) to the running VM; prints the reply.
vm_qmp() {
  python3 -I - "$VM_QMP" "$1" <<'PY'
import json, socket, sys
s = socket.socket(socket.AF_UNIX); s.settimeout(10); s.connect(sys.argv[1])
f = s.makefile("rw")
f.readline(); f.write(json.dumps({"execute": "qmp_capabilities"}) + "\n"); f.flush(); f.readline()
f.write(sys.argv[2] + "\n"); f.flush()
while True:
    line = f.readline()
    if not line: break
    if '"return"' in line or '"error"' in line: print(line.strip()); break
PY
}

# shellcheck disable=SC2046 # vm_ssh_opts prints one option per line, split on purpose
vm_ssh_ready() { ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" 'exit 0' </dev/null >/dev/null 2>&1; }

vm_wait_ssh() { # $1 = timeout seconds
  local deadline=$(( $(date +%s) + $1 ))
  while (( $(date +%s) < deadline )); do
    vm_running || { echo "error: QEMU exited while waiting for SSH" >&2; return 1; }
    vm_ssh_ready && return 0
    sleep 3
  done
  echo "error: SSH did not answer within $1 s" >&2; return 1
}

vm_wait_exit() { # $1 = timeout seconds
  local deadline=$(( $(date +%s) + $1 ))
  while vm_running; do (( $(date +%s) < deadline )) || return 1; sleep 2; done
  return 0
}

# QEMU command line shared by build and runs. $1 = disk image, $2 = UEFI vars file.
vm_qemu_args() {
  local disk="$1" vars="$2" fwd="" i
  fwd="hostfwd=tcp:127.0.0.1:${VM_SSH_PORT}-:22"
  for (( i = 0; i < VM_APP_PORT_COUNT; i++ )); do
    fwd+=",hostfwd=tcp:127.0.0.1:$((VM_APP_HOST_PORT + i))-:$((VM_APP_GUEST_PORT + i))"
  done
  printf '%s\n' \
    -name openpairing-win \
    -machine q35,accel=kvm,smm=on -global ICH9-LPC.disable_s3=1 \
    -cpu host,hv_relaxed,hv_vapic,hv_spinlocks=0x1fff,hv_time,hv_vpindex,hv_synic,hv_stimer \
    -smp "$VM_CPUS" -m "$VM_MEM" \
    -drive "if=pflash,format=raw,unit=0,readonly=on,file=$VM_OVMF_CODE" \
    -drive "if=pflash,format=raw,unit=1,file=$vars" \
    -drive "if=none,id=disk0,format=qcow2,file=$disk,discard=unmap,cache=writeback" \
    -device ide-hd,drive=disk0,bus=ide.0,bootindex=1 \
    -netdev "user,id=n0,$fwd" -device e1000e,netdev=n0 \
    -device qemu-xhci,id=xhci -device usb-tablet,bus=xhci.0 \
    -vga std -display none -vnc "127.0.0.1:$VM_VNC_DISPLAY" \
    -rtc base=utc -no-user-config -nodefaults -serial none -parallel none \
    -qmp "unix:$VM_QMP,server=on,wait=off" -pidfile "$VM_PIDFILE" -daemonize
}

# Clean shutdown: ask Windows over SSH, then ACPI, then kill. Returns 0 if it stopped cleanly.
vm_shutdown() {
  vm_running || return 0
  log "shutting down Windows"
  # shellcheck disable=SC2046
  timeout 30 ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" 'Stop-Computer -Force' </dev/null >/dev/null 2>&1 || true
  vm_wait_exit "$VM_SHUTDOWN_TIMEOUT" && return 0
  log "no exit after $VM_SHUTDOWN_TIMEOUT s: sending ACPI power button"
  vm_qmp '{"execute":"system_powerdown"}' >/dev/null 2>&1 || true
  vm_wait_exit 120 && return 0
  log "still running: killing QEMU"
  kill "$(vm_pid)" 2>/dev/null; vm_wait_exit 20 || kill -9 "$(vm_pid)" 2>/dev/null
  return 1
}
