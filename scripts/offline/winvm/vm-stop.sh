#!/usr/bin/env bash
# Shut the VM down cleanly and throw its overlay away (the base stays untouched).
#   ./vm-stop.sh        exit 0 = stopped (also when nothing was running)
#                       exit 2 = had to force it off (overlay still deleted)
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"
vm_lock
rc=0
"$(dirname "$0")/vm-forward.sh" --stop || true
if vm_running; then vm_shutdown || rc=2; fi
rm -rf "$VM_RUN"
exit $rc
