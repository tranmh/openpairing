#!/usr/bin/env bash
# Reach a port on the guest's LOOPBACK (127.0.0.1:<guest port>) from the host through an SSH
# tunnel, for programs that bind 127.0.0.1 only (no firewall prompt). The QEMU forwards
# 127.0.0.1:13000.. -> guest 3000.. only reach programs listening on 0.0.0.0 / the NIC.
#   ./vm-forward.sh <host port> <guest port>    starts the tunnel in the background
#   ./vm-forward.sh --stop                      stops all tunnels (vm-stop.sh does it too)
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
if [[ "${1:-}" == "--stop" ]]; then
  for f in "$VM_RUN"/tunnel-*.pid; do [[ -f "$f" ]] && kill "$(cat "$f")" 2>/dev/null; rm -f "$f"; done
  exit 0
fi
[[ $# -eq 2 ]] || die "usage: $0 <host port> <guest port> | --stop"
vm_running || die "VM not running (./vm-start.sh)"
ss -Hltn "sport = :$1" | grep -q . && die "host port $1 is already in use"
ssh $(vm_ssh_opts) -o ExitOnForwardFailure=yes -f -N -L "127.0.0.1:$1:127.0.0.1:$2" "$VM_USER@127.0.0.1"
pid="$(pgrep -n -f -- "-L 127.0.0.1:$1:127.0.0.1:$2")" || die "tunnel did not start"
echo "$pid" > "$VM_RUN/tunnel-$1.pid"
echo "127.0.0.1:$1 -> guest 127.0.0.1:$2 (ssh pid $pid)"
