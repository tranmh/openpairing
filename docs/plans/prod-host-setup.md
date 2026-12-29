# Plan: Production Host Setup (outside Docker)

## Context

OpenPairing2 runs on a small Ubuntu KVM VM (`openpairing01`).
Everything application-level is inside Docker (`docker-compose.yml`),
but the host itself needs a few one-time changes that are NOT captured
in compose. This file is the runbook for those changes — when we move
to a new VM, copy-paste the blocks below in order.

## Server baseline (as of 2026-04-28)

```
CPU : 2 vCPU, AMD EPYC-Rome @ 2.0 GHz (KVM)
RAM : 3.9 GB
Swap: 2 GB (swapfile, after this runbook)
OS  : Ubuntu
```

## Sizing rationale (why these changes exist)

The compose limits sum to ~4.6 GB across containers
(`db` 2 G + `app` 2 G + `caddy` 256 M + `db-backup` 256 M +
`oom-watcher` 64 M). Total VM RAM is 3.9 GB. With **no swap**, a
simultaneous peak of `app` + `db` triggers a kernel OOM-kill instead
of paging. The 2 GB swapfile is a safety net, not a performance lever
— `vm.swappiness=10` keeps the kernel preferring RAM and only swapping
under real pressure.

If future capacity planning bumps the VM to 4 vCPU / 8 GB RAM, this
swapfile can stay (cheap insurance) or be removed.

---

## Step 1: 2 GB swap file

Run each line as a separate command. Paste output back to verify
between steps.

### 1a. Create the swap file

```bash
sudo fallocate -l 2G /swapfile
```

```bash
ls -lh /swapfile
```

Fallback if `fallocate` fails (some filesystems don't support it):

```bash
sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=progress
```

### 1b. Lock permissions to root only

```bash
sudo chmod 600 /swapfile
```

```bash
ls -lh /swapfile
```

Expected: `-rw------- 1 root root 2.0G ... /swapfile`

### 1c. Format as swap

```bash
sudo mkswap /swapfile
```

Expected: prints a UUID.

### 1d. Enable swap now

```bash
sudo swapon /swapfile
```

```bash
sudo swapon --show
```

Expected: `/swapfile  file  2G  0B  -2`

### 1e. Verify memory

```bash
free -h
```

Expected: `Swap:  2.0Gi  0B  2.0Gi`

### 1f. Persist in /etc/fstab

Check first — must NOT already exist (avoid duplicate entries):

```bash
grep -c '^/swapfile' /etc/fstab
```

If `0`, append the line. If `1`, skip the next command.

```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

```bash
grep -c '^/swapfile' /etc/fstab
```

Expected: `1`

### 1g. Set swappiness=10 (prefer RAM, swap only when needed)

```bash
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swap.conf
```

```bash
sudo sysctl --system
```

```bash
cat /proc/sys/vm/swappiness
```

Expected: `10`

### 1h. Optional: confirm fstab entry actually works

This re-enables swap from `/etc/fstab` only. If it works, reboot will
also work.

```bash
sudo swapoff /swapfile
```

```bash
sudo swapon -a
```

```bash
sudo swapon --show
```

Expected: `/swapfile` reappears in the list.

---

## Rollback (remove swap)

```bash
sudo swapoff /swapfile
```

```bash
sudo sed -i '/^\/swapfile /d' /etc/fstab
```

```bash
sudo rm /swapfile
```

```bash
sudo rm -f /etc/sysctl.d/99-swap.conf
```

```bash
sudo sysctl --system
```

---

## Future host-level changes

Append new sections here whenever something is configured on the host
itself (kernel params, firewall rules, system packages, log rotation,
etc.) so a new VM can be reproduced from this single file.
