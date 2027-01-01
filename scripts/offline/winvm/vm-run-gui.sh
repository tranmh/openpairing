#!/usr/bin/env bash
# Start a program in the logged-on user's desktop session (session 1, like a double-click:
# non-elevated token, survives the SSH session, may spawn children and show windows).
#   ./vm-run-gui.sh [--elevated] [--cwd <guest dir>] <guest exe> [args...]
# Prints the started process id(s) of <guest exe>. Uses a one-shot scheduled task with
# LogonType Interactive ("run only when user is logged on"), removed again after the start.
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
level=Limited cwd=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --elevated) level=Highest; shift ;;
    --cwd) cwd="$2"; shift 2 ;;
    *) break ;;
  esac
done
[[ $# -ge 1 ]] || die "usage: $0 [--elevated] [--cwd <dir>] <guest exe> [args...]"
vm_running || die "VM not running (./vm-start.sh)"
exe="$1"; shift
ps_quote() { printf "'%s'" "${1//\'/\'\'}"; }
args=""
for a in "$@"; do
  # Windows command-line quoting of each argument (enough for paths with spaces)
  if [[ "$a" =~ [[:space:]\"] || -z "$a" ]]; then a="\"${a//\"/\\\"}\""; fi
  args+="${args:+ }$a"
done
[[ -n "$cwd" ]] || cwd="$(dirname "${exe//\\//}")"
"$(dirname "$0")/vm-ssh.sh" - <<PS
\$ErrorActionPreference = 'Stop'
\$exe = $(ps_quote "$exe"); \$argLine = $(ps_quote "$args"); \$cwd = $(ps_quote "$cwd")
\$user = (Get-CimInstance Win32_ComputerSystem).UserName
if (-not \$user) { Write-Error 'nobody is logged on to the desktop'; exit 3 }
\$name = 'op-gui-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
\$before = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { \$_.Path -eq \$exe } | ForEach-Object Id)
if (\$argLine) { \$action = New-ScheduledTaskAction -Execute \$exe -Argument \$argLine -WorkingDirectory \$cwd }
else { \$action = New-ScheduledTaskAction -Execute \$exe -WorkingDirectory \$cwd }
\$principal = New-ScheduledTaskPrincipal -UserId \$user -LogonType Interactive -RunLevel $level
\$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances Parallel
Register-ScheduledTask -TaskName \$name -Action \$action -Principal \$principal -Settings \$settings | Out-Null
Start-ScheduledTask -TaskName \$name
\$pids = @()
for (\$i = 0; \$i -lt 40 -and -not \$pids; \$i++) {
  Start-Sleep -Milliseconds 250
  \$pids = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { \$_.Path -eq \$exe -and \$before -notcontains \$_.Id } | ForEach-Object Id)
}
\$info = Get-ScheduledTaskInfo -TaskName \$name
Unregister-ScheduledTask -TaskName \$name -Confirm:\$false
if (-not \$pids) { Write-Error ("no new process of {0} (task result 0x{1:x})" -f \$exe, \$info.LastTaskResult); exit 4 }
\$pids -join ' '
PS
