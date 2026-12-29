#!/usr/bin/env bash
# Copy host files into the VM:  ./vm-copy-in.sh <host file>... <guest path>
#   guest path like C:\Users\opadmin\Desktop\ or C:/op/app.exe (directories must exist,
#   or end the path with a slash / backslash and it is created).
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
[[ $# -ge 2 ]] || die "usage: $0 <host file>... <guest path>"
vm_running || die "VM not running (./vm-start.sh)"
dest="${!#}"; srcs=("${@:1:$#-1}")
for s in "${srcs[@]}"; do [[ -e "$s" ]] || die "no such file: $s"; done
dest="${dest//\\//}"
if [[ "$dest" == */ ]]; then
  timeout 60 ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" "New-Item -ItemType Directory -Force -Path '$dest' | Out-Null" </dev/null
fi
[[ "$dest" =~ ^[A-Za-z]: ]] && dest="/$dest"
exec timeout "${VM_COPY_TIMEOUT:-900}" scp -q -r $(vm_ssh_opts | sed 's/^-p$/-P/') "${srcs[@]}" "$VM_USER@127.0.0.1:$dest"
