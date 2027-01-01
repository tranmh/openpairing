#!/usr/bin/env bash
# Run a PowerShell command in the VM as the admin user; exit code is the command's.
#   ./vm-ssh.sh 'Get-Process node'        ./vm-ssh.sh            (interactive shell)
#   echo 'script' | ./vm-ssh.sh -         (PowerShell script from stdin)
# Env: VM_SSH_TIMEOUT (seconds, default 600; 0 = none).
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
vm_running || die "VM not running (./vm-start.sh)"
t="${VM_SSH_TIMEOUT:-600}"
if [[ $# -eq 0 ]]; then exec ssh -t $(vm_ssh_opts) "$VM_USER@127.0.0.1"; fi
if [[ "$1" == "-" ]]; then
  # stdin script -> base64 -> -EncodedCommand (UTF-16LE), avoids every quoting problem
  enc="$( { echo "\$ProgressPreference = 'SilentlyContinue'"; cat; } | iconv -f UTF-8 -t UTF-16LE | base64 -w0)"
  set -- "powershell.exe -NoProfile -NonInteractive -EncodedCommand $enc; exit \$LASTEXITCODE"
fi
if [[ "$t" == 0 ]]; then exec ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" "$*" </dev/null; fi
exec timeout --kill-after=10 "$t" ssh $(vm_ssh_opts) "$VM_USER@127.0.0.1" "$*" </dev/null
