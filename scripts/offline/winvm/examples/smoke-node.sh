#!/usr/bin/env bash
# End-to-end proof of the VM tooling with node.exe standing in for the real program:
# fresh VM -> copy in -> start in the desktop session -> HTTP from the host (QEMU forward and
# SSH loopback tunnel) -> child process -> fetch log -> stop -> restart -> files gone -> stop.
# Usage: examples/smoke-node.sh [node.exe]   (default: <data dir>/downloads/node.exe — e.g.
#   https://nodejs.org/dist/v22.24.0/win-x64/node.exe, checked against that release's SHASUMS256.txt)
set -euo pipefail
V="$(cd "$(dirname "$0")/.." && pwd)"
DATA="$("$V/vm-check.sh" --data-dir)"
NODE="${1:-$DATA/downloads/node.exe}"
[[ -f "$NODE" ]] || { echo "no $NODE: pass a Windows node.exe" >&2; exit 2; }
mkdir -p "$DATA/out"
OUT="$(mktemp -d "$DATA/out/smoke-node.XXXXXX")"
trap '"$V/vm-stop.sh" >/dev/null 2>&1 || true' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

t0=$(date +%s); "$V/vm-start.sh"; echo "boot-to-ssh+desktop: $(( $(date +%s) - t0 )) s"
"$V/vm-copy-in.sh" "$NODE" "$V/examples/server.js" 'C:\op-test\'
# A) loopback-only server (what a local web app should do): no firewall prompt, SSH tunnel
"$V/vm-run-gui.sh" 'C:\op-test\node.exe' 'C:\op-test\server.js' 3000 127.0.0.1 'C:\op-test\server.log'
"$V/vm-forward.sh" 14000 3000 >/dev/null
for i in $(seq 1 20); do curl -fsS -m 5 http://127.0.0.1:14000/loopback -o "$OUT/a.json" && break; sleep 1; done
grep -q '"out": "child-ok' "$OUT/a.json" || fail "loopback server / child process"
grep -q 'Console' "$OUT/a.json" || fail "not in the desktop session"
# B) server on all interfaces through the QEMU forward 127.0.0.1:13001 -> guest 3001, with an
#    allow rule made BEFORE the first listen (else Windows shows the firewall prompt and adds
#    Block rules for the Public network)
"$V/vm-ssh.sh" 'New-NetFirewallRule -DisplayName "smoke node" -Direction Inbound -Program C:\op-test\node.exe -Action Allow -Profile Any | Out-Null'
"$V/vm-run-gui.sh" 'C:\op-test\node.exe' 'C:\op-test\server.js' 3001 0.0.0.0 'C:\op-test\server.log'
for i in $(seq 1 20); do curl -fsS -m 5 http://127.0.0.1:13001/hostfwd -o "$OUT/b.json" && break; sleep 1; done
grep -q '"out": "child-ok' "$OUT/b.json" || fail "hostfwd server"
"$V/vm-ssh.sh" '$n = @(Get-MpThreat -ErrorAction SilentlyContinue).Count; "defender threats: $n"; $b = @(Get-NetFirewallApplicationFilter | ? Program -like "*node*" | Get-NetFirewallRule | ? Action -eq Block).Count; "firewall block rules for node: $b"'
"$V/vm-copy-out.sh" 'C:\op-test\server.log' "$OUT/"
grep -c request "$OUT/server.log" | xargs echo "log requests:"
"$V/vm-stop.sh"
"$V/vm-start.sh" >/dev/null
[[ "$("$V/vm-ssh.sh" 'Test-Path C:\op-test')" == False* ]] || fail "previous run's files survived"
echo "fresh VM: previous files gone"
"$V/vm-stop.sh"
trap - EXIT
echo "PASS ($(( $(date +%s) - t0 )) s total; outputs in $OUT)"
