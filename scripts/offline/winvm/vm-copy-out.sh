#!/usr/bin/env bash
# Copy files out of the VM:  ./vm-copy-out.sh <guest path>... <host dir or file>
#   e.g. ./vm-copy-out.sh 'C:\Users\opadmin\AppData\Roaming\openpairing\logs' ./out/
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
[[ $# -ge 2 ]] || die "usage: $0 <guest path>... <host dir or file>"
vm_running || die "VM not running (./vm-start.sh)"
dest="${!#}"; srcs=()
for s in "${@:1:$#-1}"; do
  s="${s//\\//}"; [[ "$s" =~ ^[A-Za-z]: ]] && s="/$s"
  srcs+=("$VM_USER@127.0.0.1:$s")
done
[[ "$dest" == */ ]] && mkdir -p "$dest"
exec timeout "${VM_COPY_TIMEOUT:-900}" scp -q -r $(vm_ssh_opts | sed 's/^-p$/-P/') "${srcs[@]}" "$dest"
