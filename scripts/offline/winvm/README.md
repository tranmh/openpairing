# openpairing Windows test VM

A throwaway Windows 11 for smoke-testing the single-file Windows build
(`openpairing-…-win-x64.exe`) from a Linux host: `./e2e/run.sh --driver binary --target win-x64`,
which `scripts/deploy.sh` runs in step 0c (docs/plans/offline-single-binary.md, Phase 2b). Every
run starts from the same clean, read-only base image through a qcow2 overlay that is deleted
afterwards.

## Code here, data outside

The scripts live in this directory. Everything they create or download lives in **one data
directory** outside the repository:

```
OPENPAIRING_WINVM_DIR   default: ${XDG_DATA_HOME:-~/.local/share}/openpairing-winvm
  win11-eval.iso        the installer (a link to downloads/win11-eval.iso or to an --iso file)
  images/base.qcow2     the clean Windows (read-only, ~17 GiB; 64 GiB virtual)
  images/base-OVMF_VARS.fd
  base-info.txt         edition, build, evaluation end, setup log (written by build-base.sh)
  base-expires          end of the 90-day evaluation (YYYY-MM-DD)
  credentials           WIN_USER / WIN_PASS of the guest admin (chmod 600, generated)
  id_ed25519(.pub)      SSH key into the guest (chmod 600, generated)
  downloads/            ISO download, Win32-OpenSSH MSI (SHA-256 checked)
  run/                  the running VM: overlay, pid, QMP socket, tunnels (deleted on stop)
  .vm.lock              flock: one VM (run or build) at a time
```

(Not inside `~/.local/share/openpairing`: that is the Linux binary's own home.) The default is
defined once, in `vm-common.sh`; `scripts/deploy.sh`, `scripts/bootstrap-deploy.sh`
and `e2e/binary/run-binary.sh` all go through these scripts. Credentials and key are created on
the first build and never leave the data directory (they are not in the repository).

## Setting it up (another PC, a fresh clone)

```bash
./scripts/bootstrap-deploy.sh --check          # what is missing (changes nothing)
./scripts/bootstrap-deploy.sh                  # installs / builds what is missing, asks first
```

For the VM that means: the host packages (`qemu-system-x86 qemu-utils ovmf python3 iproute2
openssh-client`, `/dev/kvm` usable — group `kvm`), the ISO, then `build-base.sh` (~25 min,
unattended). The ISO:

- **download** (~7.7 GiB, to `downloads/`, resumable): accepting Microsoft's evaluation licence
  terms ([Evaluation Center](https://www.microsoft.com/en-us/evalcenter/evaluate-windows-11-enterprise))
  is up to you — `--accept-windows-eval-licence`, or type `accept` when asked; or
- **an ISO you have**: `--iso <path>` (linked, only read).

`./fetch-iso.sh --url` resolves the download link and its size without downloading.

**Adopting an existing VM directory** (one built by hand with the earlier, out-of-repo copy of
these scripts, which kept data and scripts together): `./scripts/bootstrap-deploy.sh --adopt-vm
<dir>` makes the data directory a link to it — no rebuild. Or point `OPENPAIRING_WINVM_DIR` at it.
The layout is the same; the old scripts in it are simply not used any more.

## The guest

- Windows 11 Enterprise Evaluation 26H2, build 26300.9457, English (en-US), x64.
  The evaluation ends **90 days after the build** (the guest clock is the host's real time, so
  the base image expires then too). `vm-check.sh` / `vm-status.sh` show the date; from 14 days
  before it a warning, after it the VM counts as not ready (deploy refuses to call that a smoke):
  `./scripts/bootstrap-deploy.sh --rebuild-vm` (= `./build-base.sh --force`).
- ISO: `26300.9457.260913-1737.26h2_ge_release_svc_refresh_CLIENTENTERPRISEEVAL_OEMRET_x64FRE_en-us.iso`
  from the Evaluation Center (`go.microsoft.com/fwlink/?LinkId=2382600` →
  `software-static.download.prss.microsoft.com`, 8 225 329 152 bytes), SHA-256
  `bc3f24086ebadc94489066b5ad78089e2cf5c3491e90e790bb81a2b199c10e38` (Microsoft's published hash
  for "Enterprise Eval x64 EN-US"; the pin is `VM_ISO_SHA256` in `vm-common.sh`).
  **Microsoft replaces this ISO now and then.** Then the download no longer matches the pin and
  `fetch-iso.sh` / `build-base.sh` stop and say so. Compare the new file's hash with the one
  Microsoft publishes on the Evaluation Center page; if they agree, build with
  `VM_ISO_SHA256=<new hash>` set, then update the pin here and in `vm-common.sh` in a commit.
  The answer file selects the edition by name, so a newer 26H2/later build normally works as is.
- QEMU/KVM, q35, UEFI (OVMF, Secure Boot off), no TPM: Windows 11's checks are bypassed by
  the documented `HKLM\SYSTEM\Setup\LabConfig` keys in `autounattend.xml`. 4 vCPUs, 4 GiB RAM
  (`VM_CPUS`, `VM_MEM`). AHCI/SATA disk, e1000e NIC, USB tablet: inbox drivers only.
- Account `opadmin` (local administrator), password in `credentials`, automatic logon to the
  desktop. SSH key `id_ed25519`; SSH shell is Windows PowerShell 5.1, elevated.
- Microsoft Defender (real-time + tamper protection), SmartScreen and Windows Firewall are at
  their defaults. The network is classed **Public**. Windows Update: no automatic restarts
  (`NoAutoRebootWithLoggedOnUsers=1`, `AUOptions=2` = notify before download). Sleep,
  hibernate and monitor-off are disabled; no lock screen.

## Ports (all bound to 127.0.0.1 on the host)

| host            | guest       | what                                                    |
|-----------------|-------------|---------------------------------------------------------|
| 12222           | 22          | SSH (OpenSSH for Windows, inbox capability)              |
| 13000–13004     | 3000–3004   | QEMU forward to the guest NIC (needs 0.0.0.0 + firewall) |
| 5975 (VNC :75)  | screen      | debugging only, no password; or `./vm-screenshot.sh`     |
| any (`vm-forward.sh`) | 127.0.0.1:any | SSH tunnel to the guest loopback                |

## Scripts

All exit non-zero on failure, have timeouts, and use one lock (`.vm.lock`, flock): `vm-start`,
`vm-stop` and `build-base` refuse to run while another of them runs, and `vm-start` /
`build-base` refuse while any openpairing test VM is up, of any data directory (one VM at a
time). Nothing secret is printed.

| script | what |
|--------|------|
| `./vm-check.sh` | is the VM usable (host tools, OVMF, KVM, base, key, evaluation date)? Read-only; exit 0 = ready. `--data-dir` prints the data directory. |
| `./fetch-iso.sh --iso <path> \| --accept-windows-eval-licence \| --url` | put the ISO into the data directory (see above). |
| `./build-base.sh [--force]` | build the base from the ISO, unattended (see below). |
| `./vm-start.sh` | fresh overlay, boot, wait for SSH and the desktop (explorer.exe); prints `ready <s>`. ~10 s. |
| `./vm-ssh.sh '<PowerShell>'` | run a command; exit code is the command's. `./vm-ssh.sh -` reads a PowerShell script from stdin (sent as `-EncodedCommand`, no quoting trouble). No argument = interactive shell. `VM_SSH_TIMEOUT` (default 600 s). |
| `./vm-copy-in.sh <file>... <guest path>` | scp into the guest; a guest path ending in `\` or `/` is created as a directory. |
| `./vm-copy-out.sh <guest path>... <host dir/>` | scp out (files or directories). |
| `./vm-run-gui.sh [--elevated] [--cwd dir] <guest exe> [args]` | start a program **in the logged-on desktop session** (session 1), non-elevated like a double-click; prints its pid. Survives the SSH session; may spawn children and open windows. |
| `./vm-forward.sh <host port> <guest port>` | background SSH tunnel host 127.0.0.1:port → guest 127.0.0.1:port (for servers bound to loopback). `--stop` ends all; `vm-stop.sh` does it too. |
| `./vm-screenshot.sh [out.png]` | PNG of the guest screen (to see dialogs such as SmartScreen or the firewall prompt). |
| `./vm-stop.sh` | `Stop-Computer` (≈5 s), then ACPI, then kill; deletes the overlay. Exit 2 = had to force it. |
| `./vm-status.sh` | exit 0 running + SSH, 1 running without SSH, 3 stopped. |
| `examples/smoke-node.sh [node.exe]` | the end-to-end proof with a Windows `node.exe` as a stand-in (~66 s). |

Typical test script (from the repository root):

```bash
V=scripts/offline/winvm
"$V/vm-start.sh" || exit 1
trap '"$V/vm-stop.sh"' EXIT
"$V/vm-copy-in.sh" dist-offline/openpairing-1.2.3-win-x64.exe 'C:\Users\opadmin\Desktop\'
"$V/vm-run-gui.sh" 'C:\Users\opadmin\Desktop\openpairing-1.2.3-win-x64.exe'
"$V/vm-forward.sh" 14000 3000            # the app listens on guest 127.0.0.1:3000
curl --retry 30 --retry-connrefused --retry-delay 2 -fsS http://127.0.0.1:14000/
"$V/vm-copy-out.sh" 'C:\Users\opadmin\AppData\Roaming\openpairing\logs' ./winvm-logs/
```

## What Windows does with such a program (found with node.exe as the stand-in)

- **Launching:** `Start-Process` from SSH runs in session 0 inside the SSH session's job and
  is killed when the SSH command ends: unusable. A scheduled task with
  `LogonType Interactive` ("run only when user is logged on"), started on demand and
  unregistered again (`vm-run-gui.sh`), runs in the desktop session (session 1, "Console"),
  keeps running after SSH ends and can spawn child processes (`cmd.exe` child verified). A
  console program gets a visible Windows Terminal window. psexec was not needed.
- **Firewall:** a program listening on `0.0.0.0` in the desktop session triggers the
  "Do you want to allow public and private networks to access this app?" prompt, and while
  it is unanswered Windows adds two **Block** rules for that exe on the Public profile, so
  even a later port allow rule does not help. Listening on `127.0.0.1` causes no prompt (use
  `vm-forward.sh` to reach it). To test a 0.0.0.0 server through the QEMU forward, create a
  program allow rule *before* the first start:
  `New-NetFirewallRule -DisplayName x -Direction Inbound -Program <exe> -Action Allow -Profile Any`.
- **SmartScreen:** files copied in by scp carry no Mark of the Web and are started with
  CreateProcess by the task scheduler, so SmartScreen does not look at them. To test the
  real download experience, add the MOTW and open the file through Explorer, e.g.:
  ```powershell
  Set-Content $f -Stream Zone.Identifier -Value "[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=https://example.org/x.exe"
  # then, in the desktop session: a scheduled task (Interactive) running  explorer.exe $f
  ```
  Result: the signed node.exe started without a dialog; the same file with its signature
  removed showed **"Windows protected your PC — Microsoft Defender SmartScreen prevented an
  unrecognized app from starting"** (only "Don't run" until "More info" is clicked). An
  unsigned Node single-executable will get that dialog for real users. The releases are
  self-signed since 2026-12-20 (`scripts/offline/sign.sh`): Windows does not trust that
  certificate, so expect the same dialog (publisher unknown); only a CA certificate changes
  it (docs/plans/offline-single-binary.md, "Code signing").
- **Defender:** no detections or blocks (node.exe, an unsigned copy, server + child).

## Building the base image

```bash
./scripts/bootstrap-deploy.sh                 # first time (ISO + build)
./scripts/bootstrap-deploy.sh --rebuild-vm    # replace it (expired evaluation)
scripts/offline/winvm/build-base.sh [--force] # the build alone, ISO already in place
```

~23–25 min unattended (measured: 23 min 22 s, of which ~8 min is the OpenSSH download). Needs
24 GiB free in the data directory and the VM's 4 GiB of memory (+2 GiB headroom). ISO check,
answer-file "USB stick" (a QEMU vvfat view of `<data>/build/stick/`: `autounattend.xml` with the
credentials filled in, `op-setup.ps1`, the public key, a fallback OpenSSH MSI), boot (the script
presses space for the UEFI "Press any key to boot from CD" prompt), install, first logon runs
`op-setup.ps1` (auto-logon, power, Windows Update policy, OpenSSH Server from Windows Update —
~10 min — or, offline, the Win32-OpenSSH MSI from the stick; default shell,
`administrators_authorized_keys` with Administrators/SYSTEM-only ACL, firewall rule for 22),
Defender signature update, 5 min settle, clean shutdown, then `images/base.qcow2` +
`images/base-OVMF_VARS.fd` (chmod 444), `base-info.txt` and `base-expires`. The old base is only
replaced at the very end; the stick (it holds the password) is deleted on every exit. Watch it
on VNC 127.0.0.1:5975 or with `./vm-screenshot.sh`. `credentials` and `id_ed25519` are reused if
present (delete them to get new ones). Files: `unattend/autounattend.xml.in`,
`unattend/op-setup.ps1`, `downloads/OpenSSH-Win64.msi` (Win32-OpenSSH 10.4.0.0, SHA-256 checked).

Disk: ISO 7.7 GiB, base image ~17 GiB (64 GiB virtual), overlay of a run ~0.1–1 GiB.
