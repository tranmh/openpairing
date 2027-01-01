#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Make this PC ready to run ./scripts/deploy.sh — from a fresh `git clone`.
#
#   ./scripts/bootstrap-deploy.sh --check     change nothing; list what is missing
#                                             (exit 0 = ready, 1 = something required missing)
#   ./scripts/bootstrap-deploy.sh             check, then set up what it can (asks first)
#
# Options:
#   --yes                    run the printed sudo commands without asking (sudo still asks
#                            for its password); never accepts a licence for you
#   --no-windows-vm          leave the Windows test VM out (deploy then needs --skip-windows-smoke)
#   --no-offline-binaries    leave out everything only the offline binaries need (bwrap, the VM,
#                            signing) — for ./scripts/deploy.sh --skip-offline-binaries
#   --no-signing             leave out the code-signing key pair and tools (deploy then needs
#                            --skip-signing, or its own OPENPAIRING_SIGN_COMMAND)
#   --adopt-vm <dir>         use an existing VM data directory (e.g. one built by hand
#                            elsewhere on this PC): the data directory becomes a link to it
#   --iso <path>             build the VM from this Windows ISO (linked, only read)
#   --accept-windows-eval-licence
#                            allow downloading the Windows 11 Enterprise Evaluation ISO from
#                            Microsoft (~7.7 GiB); that download means accepting Microsoft's
#                            evaluation licence terms. Without it: asked on a terminal, else
#                            the script stops and says so.
#   --rebuild-vm             rebuild the VM's base image (an evaluation ends after 90 days)
#
# Idempotent: what is there is kept; run it again any time.
#
# What the deploy path needs (scripts/deploy.sh, steps 0 to 8; docs/plans/offline-single-binary.md):
#   System (Debian / Ubuntu packages; installed with sudo after a confirmation):
#     git, curl, tar, gzip, unzip, xz-utils, coreutils, ca-certificates
#     Node.js >= 22 + npm (npm 11 recommended: it writes package-lock.json)
#     docker + compose plugin, daemon reachable by this user (steps 0a / 0b: the image build and
#       its smoke; the binary smoke's sync pass: a throwaway postgres:16)
#     openssh-client (ssh / scp to the server, and to the VM)
#     pigz (optional: faster image compression, step 6 falls back to gzip)
#     JDK (default-jdk-headless; optional for the deploy: the unit tests of JaVaFo run with it,
#       the offline build downloads its own Temurin JDK)
#     Offline binaries (step 0c): bubblewrap (bwrap: the Linux smoke cuts the network in an
#       unprivileged network namespace); osslsigncode + openssl (signing, scripts/offline/sign.sh)
#     Windows test VM (step 0c): qemu-system-x86, qemu-utils, ovmf, python3, iproute2,
#       util-linux, libc-bin; /dev/kvm usable by this user (group kvm)
#   In the repository (done here): npm ci, npx prisma generate, bin/bbpPairings
#     (npm run install-bbp), bin/javafo.jar (npm run install-javafo), Playwright's Chromium
#     (npx playwright install chromium: the binary smoke's LAN pass drives a phone-sized page;
#     its system libraries: sudo npx playwright install-deps chromium). No .env and no
#     admin.yml are needed to deploy (the server keeps its own .env; admin.yml is a dev-only
#     file the deploy leaves out).
#   Network during the deploy: npm registry (npm audit fix), GitHub (git push / fetch,
#     Temurin and bbpPairings downloads), nodejs.org, registry.npmjs.org, rrweb.org,
#     Docker Hub (node / postgres images).
#   Only you can provide: SSH access to the server (the REMOTE_HOST of deploy.sh, key auth,
#     BatchMode), push access to origin, and running deploy.sh from the primary checkout
#     on master.
#   Code-signing key pair (outside the repository: OPENPAIRING_SIGN_DIR, default
#     ~/.config/openpairing/signing): a self-signed certificate + its private key, created here
#     by scripts/offline/sign-setup.sh (never overwritten; back the directory up).
#   Windows test VM data (outside the repository, one directory: OPENPAIRING_WINVM_DIR,
#     default ${XDG_DATA_HOME:-~/.local/share}/openpairing-winvm): the ISO (~7.7 GiB), the
#     base image (~17 GiB), generated credentials + SSH key. Built here in ~25 min, unattended.
# ──────────────────────────────────────────────────────────
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
WINVM="$ROOT/scripts/offline/winvm"
MIN_NODE_MAJOR=22
NPM_MAJOR=11

# ─── Pure decisions (sourced by scripts/__tests__/bootstrap-deploy.test.sh) ──

# pkg_for_tool <command>: the Debian / Ubuntu package that provides it.
pkg_for_tool() {
  case "$1" in
    git) echo git ;;
    curl) echo curl ;;
    tar) echo tar ;;
    gzip) echo gzip ;;
    unzip) echo unzip ;;
    xz) echo xz-utils ;;
    sha256sum|du|df|stat|mktemp) echo coreutils ;;
    ssh|scp|ssh-keygen) echo openssh-client ;;
    pigz) echo pigz ;;
    bwrap) echo bubblewrap ;;
    java|javac) echo default-jdk-headless ;;
    qemu-system-x86_64) echo qemu-system-x86 ;;
    qemu-img) echo qemu-utils ;;
    python3) echo python3 ;;
    flock) echo util-linux ;;
    ss) echo iproute2 ;;
    iconv) echo libc-bin ;;
    osslsigncode) echo osslsigncode ;;
    openssl) echo openssl ;;
    ovmf) echo ovmf ;;
    *) return 1 ;;
  esac
}

# apt_install_line <package>…: the install command for these packages (deduplicated, sorted),
# empty without packages.
apt_install_line() {
  [[ $# -gt 0 ]] || return 0
  local pkgs
  pkgs="$(printf '%s\n' "$@" | LC_ALL=C sort -u | tr '\n' ' ')"
  echo "sudo apt-get install -y ${pkgs% }"
}

# node_major <version string such as v22.22.1>: the major version, 0 when unknown.
node_major() {
  local v="${1#v}"
  v="${v%%.*}"
  [[ "$v" =~ ^[0-9]+$ ]] && echo "$v" || echo 0
}

# vm_plan <has_base 0|1> <days_left or ""> <has_iso 0|1> <iso_arg> <accept 0|1> <adopt_dir> <rebuild 0|1>
# What to do about the Windows test VM, one step per line:
#   ready | adopt | offer-rebuild (expired) | iso-link | iso-download | need-licence | build | rebuild
vm_plan() {
  local has_base="$1" days="$2" has_iso="$3" iso="$4" accept="$5" adopt="$6" rebuild="$7"
  if [[ -n "$adopt" ]]; then echo adopt; return 0; fi
  local build=""
  if [[ "$has_base" == 1 ]]; then
    if [[ "$rebuild" == 1 ]]; then build=rebuild
    elif [[ -n "$days" ]] && (( days < 0 )); then echo offer-rebuild; return 0
    else echo ready; return 0
    fi
  else
    build=build
  fi
  if [[ -n "$iso" ]]; then echo iso-link
  elif [[ "$has_iso" == 1 ]]; then :
  elif [[ "$accept" == 1 ]]; then echo iso-download
  else echo need-licence
  fi
  echo "$build"
}

# vm_disk_needed_gib <iso to download 0|1>: free disk the VM build needs in the data directory.
vm_disk_needed_gib() {
  if [[ "$1" == 1 ]]; then echo $(( 24 + 8 )); else echo 24; fi
}

# node_modules_mismatch <repo>: what in node_modules differs from package-lock.json (npm's own
# record of the install, node_modules/.package-lock.json, against the lock: versions of every
# locked package, platform-optional ones aside); empty when they agree. File dates are no
# measure: a git checkout or merge touches package-lock.json without changing a version.
node_modules_mismatch() {
  node - "$1" <<'JS'
const fs = require("fs"), path = require("path");
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(process.argv[2], f), "utf8")).packages || {}; } catch { return null; } };
const lock = read("package-lock.json"), installed = read("node_modules/.package-lock.json");
if (!lock || !installed) { console.log("no npm install record"); process.exit(0); }
const diff = [];
for (const [k, v] of Object.entries(lock)) {
  if (!k.startsWith("node_modules/") || v.link) continue;
  const h = installed[k];
  if (!h) { if (!v.optional && !v.devOptional && !v.peer) diff.push(`${k.slice(13)} not installed`); continue; }
  if (v.version && h.version !== v.version) diff.push(`${k.slice(13)} ${h.version} installed, ${v.version} locked`);
}
for (const k of Object.keys(installed)) if (k.startsWith("node_modules/") && !lock[k] && !installed[k].extraneous) diff.push(`${k.slice(13)} not in the lock`);
if (diff.length) console.log(diff.slice(0, 3).join("; ") + (diff.length > 3 ? ` (+${diff.length - 3} more)` : ""));
JS
}

# chromium_launch_problem <repo>: empty when Playwright's headless Chromium starts, else the
# first line of its error ("Executable doesn't exist …" = not downloaded; else system libraries).
chromium_launch_problem() {
  (cd "$1" && timeout 90 node -e 'require("@playwright/test").chromium.launch().then((b) => b.close()).then(() => {}, (e) => { console.log(String(e.message).split("\n")[0]); })' 2>&1) || echo "launch timed out"
}

# ─── Output ──
if [[ -t 1 ]]; then G=$'\033[32m' Y=$'\033[33m' R=$'\033[31m' B=$'\033[1m' D=$'\033[2m' N=$'\033[0m'
else G="" Y="" R="" B="" D="" N=""; fi
FAILS=0
WARNS=0
ok()      { printf "  ${G}ok${N}       %s\n" "$1"; }
missing() { printf "  ${R}MISSING${N}  %s\n           ${D}-> %s${N}\n" "$1" "$2"; FAILS=$((FAILS + 1)); }
warn()    { printf "  ${Y}warning${N}  %s\n           ${D}-> %s${N}\n" "$1" "$2"; WARNS=$((WARNS + 1)); }
section() { printf "\n${B}%s${N}\n" "$1"; }
have()    { command -v "$1" >/dev/null 2>&1; }
interactive() { [[ -t 0 && -t 1 ]]; }
ask() { # ask "question" → 0 on y
  local a=""
  interactive || return 1
  read -r -p "$1 [y/N] " a || a=""
  [[ "$a" =~ ^[yY]$ ]]
}

# ─── State ──
CHECK=0 ASSUME_YES=0 WITH_VM=1 WITH_OFFLINE=1 WITH_SIGNING=1 ADOPT="" ISO="" ACCEPT=0 REBUILD=0
APT_PKGS=()       # packages to install
SUDO_CMDS=()      # other commands that need root (groups, services)
NODE_OK=0
RELOGIN=0

usage() { sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'; }

# ─── 1. System ──
check_system() {
  section "System packages and services"
  local t missing_tools=()
  for t in git curl tar gzip unzip xz sha256sum ssh scp; do
    if have "$t"; then :; else missing_tools+=("$t"); fi
  done
  if [[ ${#missing_tools[@]} -eq 0 ]]; then ok "base tools (git curl tar gzip unzip xz sha256sum ssh scp)"
  else
    for t in "${missing_tools[@]}"; do APT_PKGS+=("$(pkg_for_tool "$t")"); done
    missing "base tools: ${missing_tools[*]}" "$(apt_install_line "${APT_PKGS[@]}")"
  fi
  [[ -d /etc/ssl/certs ]] || { APT_PKGS+=(ca-certificates); missing "CA certificates" "sudo apt-get install -y ca-certificates"; }

  # Node.js + npm
  if have node && (( $(node_major "$(node -v 2>/dev/null)") >= MIN_NODE_MAJOR )) && have npm && have npx; then
    ok "node $(node -v)"
    NODE_OK=1
    local npm_v; npm_v="$(npm -v 2>/dev/null || echo 0)"
    if [[ "${npm_v%%.*}" == "$NPM_MAJOR" ]]; then ok "npm $npm_v"
    else warn "npm $npm_v (package-lock.json is written by npm $NPM_MAJOR)" "sudo npm install -g npm@$NPM_MAJOR"; fi
  else
    local cand=""
    have apt-cache && cand="$(apt-cache policy nodejs 2>/dev/null | sed -n 's/^ *Candidate: *//p' | sed 's/^[0-9]*://; s/\..*//')"
    if [[ "$cand" =~ ^[0-9]+$ ]] && (( cand >= MIN_NODE_MAJOR )); then
      APT_PKGS+=(nodejs npm)
      missing "Node.js >= $MIN_NODE_MAJOR + npm ($(have node && node -v || echo none))" "sudo apt-get install -y nodejs npm"
    else
      missing "Node.js >= $MIN_NODE_MAJOR + npm ($(have node && node -v || echo none); this release's package: ${cand:-none})" \
        "install Node.js $MIN_NODE_MAJOR from https://nodejs.org or NodeSource, then run this again"
    fi
  fi

  # Docker
  if ! have docker; then
    APT_PKGS+=(docker.io docker-compose-v2)
    missing "docker" "sudo apt-get install -y docker.io docker-compose-v2  (docker.com's docker-ce works too)"
  else
    if docker compose version >/dev/null 2>&1; then ok "docker compose $(docker compose version --short 2>/dev/null)"
    elif dpkg -s docker-ce >/dev/null 2>&1; then APT_PKGS+=(docker-compose-plugin); missing "docker compose plugin" "sudo apt-get install -y docker-compose-plugin"
    else APT_PKGS+=(docker-compose-v2); missing "docker compose plugin" "sudo apt-get install -y docker-compose-v2"; fi
    if docker info >/dev/null 2>&1; then ok "docker daemon reachable"
    else
      local err; err="$(docker info 2>&1 >/dev/null | tail -1)"
      if [[ "$err" == *"ermission denied"* ]]; then
        if id -nG "$(id -un)" | tr ' ' '\n' | grep -qx docker; then
          RELOGIN=1
          missing "no access to the docker socket: this login session predates the docker group" "log out and back in (this terminal only: newgrp docker)"
        else
          SUDO_CMDS+=("sudo usermod -aG docker $(id -un)")
          RELOGIN=1
          missing "no access to the docker socket: $(id -un) is not in the docker group" "sudo usermod -aG docker $(id -un), then log out and back in"
        fi
      else
        SUDO_CMDS+=("sudo systemctl enable --now docker")
        missing "docker daemon not running ($err)" "sudo systemctl enable --now docker"
      fi
    fi
  fi

  if have pigz; then ok "pigz"; else warn "pigz missing (step 6 compresses the image with gzip instead: slower)" "sudo apt-get install -y pigz"; fi
  if have java && have javac; then ok "JDK ($(java -version 2>&1 | head -1))"
  else warn "no JDK (java + javac): the JaVaFo unit tests are skipped; the deploy itself does not need it" "sudo apt-get install -y default-jdk-headless"; fi

  if [[ $WITH_OFFLINE == 1 ]]; then
    if ! have bwrap; then
      APT_PKGS+=(bubblewrap)
      missing "bwrap (bubblewrap): the Linux binary smoke cuts the network with it" "sudo apt-get install -y bubblewrap"
    elif bwrap --dev-bind / / --unshare-net --die-with-parent true >/dev/null 2>&1; then
      ok "bwrap --unshare-net works"
    else
      missing "bwrap is installed but cannot create a network namespace (unprivileged user namespaces blocked?)" \
        "Ubuntu: the apparmor package's bwrap-userns-restrict profile allows it (sudo apt-get install apparmor; sudo systemctl reload apparmor); else: sudo sysctl kernel.unprivileged_userns_clone=1"
    fi
  fi
}

# ─── 2. Repository ──
REPO_TODO=()   # commands to run in the repository
check_repo() {
  section "Repository ($ROOT)"
  if [[ -d "$ROOT/node_modules" && -x "$ROOT/node_modules/.bin/next" ]]; then
    local stale=""
    [[ $NODE_OK == 1 ]] && stale="$(node_modules_mismatch "$ROOT")"
    if [[ -n "$stale" ]]; then
      REPO_TODO+=("npm ci"); missing "node_modules do not match package-lock.json: $stale" "npm ci"
    else ok "node_modules"; fi
  else
    REPO_TODO+=("npm ci"); missing "node_modules" "npm ci"
  fi
  if [[ -f "$ROOT/src/generated/prisma/client.ts" ]] \
     && [[ -z "$(find "$ROOT/prisma" -name '*.prisma' -newer "$ROOT/src/generated/prisma/client.ts" 2>/dev/null | head -1)" ]]; then
    ok "Prisma client generated"
  else
    REPO_TODO+=("npx prisma generate"); missing "Prisma client (src/generated/prisma)" "npx prisma generate"
  fi
  if [[ -x "$ROOT/bin/bbpPairings" ]]; then ok "bin/bbpPairings"
  else REPO_TODO+=("npm run install-bbp"); missing "bin/bbpPairings (unit tests, the server image's engine)" "npm run install-bbp"; fi
  if [[ -f "$ROOT/bin/javafo.jar" ]]; then ok "bin/javafo.jar"
  else REPO_TODO+=("npm run install-javafo"); missing "bin/javafo.jar (the offline binaries embed it)" "npm run install-javafo"; fi
  # Playwright's Chromium: the binary smoke's LAN specs (lan.spec.ts, lan-sweep.spec.ts) open a
  # page. A real launch says whether the browser and its system libraries are there.
  if [[ $WITH_OFFLINE == 1 && $NODE_OK == 1 && -d "$ROOT/node_modules/@playwright/test" ]]; then
    local pw
    pw="$(chromium_launch_problem "$ROOT")"
    if [[ -z "$pw" ]]; then ok "Playwright Chromium launches"
    elif [[ "$pw" == *"Executable doesn't exist"* ]]; then
      REPO_TODO+=("npx playwright install chromium")
      missing "Playwright Chromium (the binary smoke's LAN pass opens pages)" "npx playwright install chromium"
    else
      SUDO_CMDS+=("sudo env PATH=$PATH $ROOT/node_modules/.bin/playwright install-deps chromium")
      missing "Playwright Chromium does not start: $pw" "sudo env PATH=\$PATH npx playwright install-deps chromium  (its system libraries)"
    fi
  fi
  local free_gib
  free_gib=$(( $(df --output=avail -k "$ROOT" | tail -1) / 1024 / 1024 ))
  if (( free_gib >= 20 )); then ok "$free_gib GiB free for the builds"
  else warn "only $free_gib GiB free on the repository's disk" "the image, node_modules, the offline build cache and dist-offline/ take ~15 GiB"; fi
  local mem_gib
  mem_gib=$(( $(awk '/MemTotal/ {print $2}' /proc/meminfo) / 1024 / 1024 ))
  if (( mem_gib >= 15 )); then ok "$mem_gib GiB RAM"
  else warn "$mem_gib GiB RAM" "next build needs several GiB, the Windows VM 4 GiB more; 16 GiB recommended"; fi
}

run_repo_setup() {
  [[ ${#REPO_TODO[@]} -gt 0 ]] || return 0
  [[ $NODE_OK == 1 ]] || { echo "Node.js is missing: the repository setup waits for it." >&2; return 1; }
  local cmd
  for cmd in "${REPO_TODO[@]}"; do
    printf '\n%s$ %s%s\n' "$B" "$cmd" "$N"
    if (cd "$ROOT" && IFS=' ' && eval "$cmd"); then continue; fi
    # Playwright ships no browser builds for Ubuntu >= 25: the 24.04 ones work (as in the Makefile).
    if [[ "$cmd" == "npx playwright install"* ]] && (. /etc/os-release && [[ "$ID" == ubuntu && "${VERSION_ID%%.*}" -ge 25 ]]) 2>/dev/null; then
      echo "retrying with PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64"
      (cd "$ROOT" && IFS=' ' && export PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 && eval "$cmd") && continue
    fi
    echo "failed: $cmd" >&2; return 1
  done
}

# ─── 3. What only the user can provide ──
check_user() {
  section "Access only you can provide (checked without connecting)"
  local remote host
  remote="$(sed -n 's/^REMOTE_HOST="\(.*\)"$/\1/p' "$ROOT/scripts/deploy.sh" | head -1)"
  host="${remote#*@}"
  if [[ -z "$host" ]]; then
    warn "REMOTE_HOST not found in scripts/deploy.sh" "check the script"
  elif ! have ssh; then
    missing "ssh to $remote" "install openssh-client first"
  else
    local cfg hostname ids id found=""
    cfg="$(ssh -G "$remote" 2>/dev/null || true)"
    hostname="$(sed -n 's/^hostname //p' <<<"$cfg" | head -1)"
    if [[ "$hostname" == "$host" ]] && ! getent hosts "$host" >/dev/null 2>&1; then
      warn "ssh: '$host' is not in ~/.ssh/config and does not resolve right now (a VPN / tailnet name that is down?)" \
        "make it reachable, or add 'Host $host' with HostName <server address>, User root and IdentityFile <key> to ~/.ssh/config (the deploy logs in as $remote, key auth only)"
    else
      ok "ssh: $remote -> ${hostname:-?}"
    fi
    ids="$(sed -n 's/^identityfile //p' <<<"$cfg")"
    while IFS= read -r id; do
      [[ -n "$id" ]] || continue
      id="${id/#\~/$HOME}"
      if [[ -f "$id" ]]; then found="$id"; fi
    done <<<"$ids"
    if [[ -n "$found" ]] || { have ssh-add && ssh-add -l >/dev/null 2>&1; }; then
      ok "ssh key: ${found:-from the ssh agent} (whether the server accepts it shows at deploy step 0)"
    else
      missing "no SSH key for $remote (none of ssh's identity files exists, no agent key)" \
        "put the deploy key in ~/.ssh and name it in the Host block (IdentityFile); its public half must be in the server's authorized_keys"
    fi
  fi
  if git -C "$ROOT" remote get-url origin >/dev/null 2>&1; then
    ok "git remote origin: $(git -C "$ROOT" remote get-url origin) (push access shows at deploy step 1)"
  else
    missing "no git remote 'origin'" "git remote add origin <url> (deploy step 1 pushes master there)"
  fi
  local common
  common="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  if [[ -n "$common" && "$(dirname "$common")" != "$ROOT" ]]; then
    warn "this is a worktree; deploy.sh runs only from the primary checkout $(dirname "$common")" "cd $(dirname "$common") && ./scripts/deploy.sh"
  fi
}

# ─── 3a. Code signing ──
SIGN_SETUP="$ROOT/scripts/offline/sign-setup.sh"
SIGN_TODO=0
check_signing() {
  section "Code signing of the offline binaries (step 0c; scripts/offline/sign-setup.sh)"
  local t tools_ok=1
  for t in osslsigncode openssl; do
    if ! have "$t"; then
      tools_ok=0
      APT_PKGS+=("$(pkg_for_tool "$t")")
      missing "$t (signing the offline binaries)" "sudo apt-get install -y $(pkg_for_tool "$t")"
    fi
  done
  [[ $tools_ok == 1 ]] && ok "osslsigncode + openssl"
  # Without openssl the key pair cannot be checked: set up once the packages are in.
  if ! have openssl; then SIGN_TODO=1; return 0; fi
  local out rc=0
  out="$("$SIGN_SETUP" --check 2>&1)" || rc=$?
  if [[ $rc -eq 0 ]]; then
    ok "key pair in ${OPENPAIRING_SIGN_DIR:-~/.config/openpairing/signing}, certificate $(sed -n 's/^ok *SHA-256 fingerprint //p' <<<"$out")"
    return 0
  fi
  # Problems of the tools were reported above; the rest are the key pair's.
  local first
  first="$(grep -E '^problem' <<<"$out" | grep -vE 'is not installed' | head -n1 | sed 's/^problem *//' || true)"
  [[ -n "$first" ]] || return 0
  # sign-setup.sh is safe to run whatever the state: it creates a missing pair and never overwrites.
  SIGN_TODO=1
  if grep -qE '^problem +(no signing directory|no private key|no certificate)' <<<"$out"; then
    missing "code-signing key pair: $first" "$SIGN_SETUP  (run by this script: a self-signed certificate; an existing file is never overwritten)"
  else
    missing "code-signing key pair: $first" "see $SIGN_SETUP --check; rotate: move the directory away, then run $SIGN_SETUP"
  fi
}

# ─── 4. Windows test VM ──
VM_DATA=""
VM_DAYS=""
VM_HAS_BASE=0
VM_HAS_ISO=0
read_vm_state() {
  VM_DATA="$("$WINVM/vm-check.sh" --data-dir)"
  VM_HAS_BASE=0 VM_HAS_ISO=0 VM_DAYS=""
  [[ -f "$VM_DATA/images/base.qcow2" && -f "$VM_DATA/images/base-OVMF_VARS.fd" ]] && VM_HAS_BASE=1
  [[ -e "$VM_DATA/win11-eval.iso" ]] && VM_HAS_ISO=1
  if [[ $VM_HAS_BASE == 1 ]]; then
    local exp
    # shellcheck source=scripts/offline/winvm/vm-common.sh
    exp="$(source "$WINVM/vm-common.sh" && vm_base_expiry 2>/dev/null)" || exp=""
    [[ -n "$exp" ]] && VM_DAYS="$(source "$WINVM/vm-common.sh" && vm_days_left "$exp")"
  fi
  return 0
}

check_vm() {
  section "Windows test VM (step 0c smokes the Windows binary in it)"
  local out rc=0
  out="$("$WINVM/vm-check.sh")" || rc=$?
  printf '%s\n' "$out" | sed '1d'
  if [[ $rc -ne 0 ]]; then
    FAILS=$((FAILS + 1))
    local pkgs
    pkgs="$(sed -n 's/^ *MISSING  host packages: //p' <<<"$out")"
    # shellcheck disable=SC2206 # a list of package names
    [[ -n "$pkgs" ]] && APT_PKGS+=($pkgs)
    if grep -q '/dev/kvm is not usable' <<<"$out"; then SUDO_CMDS+=("sudo usermod -aG kvm $(id -un)"); RELOGIN=1; fi
  fi
}

adopt_vm() {
  local src
  src="$(realpath -e "$ADOPT")" || { echo "no such directory: $ADOPT" >&2; return 1; }
  [[ -f "$src/images/base.qcow2" && -f "$src/images/base-OVMF_VARS.fd" && -f "$src/id_ed25519" && -f "$src/credentials" ]] \
    || { echo "$src is not a VM data directory (images/base.qcow2, images/base-OVMF_VARS.fd, id_ed25519, credentials)" >&2; return 1; }
  if [[ -L "$VM_DATA" && "$(realpath -e "$VM_DATA" 2>/dev/null)" == "$src" ]]; then
    echo "already adopted: $VM_DATA -> $src"; return 0
  fi
  if [[ -e "$VM_DATA" || -L "$VM_DATA" ]]; then
    if [[ -d "$VM_DATA" && ! -L "$VM_DATA" && -z "$(ls -A "$VM_DATA")" ]]; then rmdir "$VM_DATA"
    else echo "$VM_DATA exists already; move it away to adopt $src (or set OPENPAIRING_WINVM_DIR=$src)" >&2; return 1; fi
  fi
  mkdir -p "$(dirname "$VM_DATA")"
  ln -s "$src" "$VM_DATA"
  echo "adopted: $VM_DATA -> $src (its own scripts there are not used; the repository's are)"
}

setup_vm() {
  read_vm_state
  local step plan
  plan="$(vm_plan "$VM_HAS_BASE" "$VM_DAYS" "$VM_HAS_ISO" "$ISO" "$ACCEPT" "$ADOPT" "$REBUILD")"
  for step in $plan; do
    case "$step" in
      ready) return 0 ;;
      adopt) adopt_vm || return 1; ADOPT=""; setup_vm; return $? ;;
      offer-rebuild)
        echo "The Windows evaluation of the base image has expired."
        if ask "Rebuild the base image now (~25 min, unattended)?"; then REBUILD=1; setup_vm; return $?; fi
        echo "Rebuild later with: $0 --rebuild-vm" >&2; return 1 ;;
      need-licence)
        cat <<EOF

The VM is built from the Windows 11 Enterprise Evaluation ISO (~7.7 GiB, free from Microsoft).
Downloading it means accepting Microsoft's evaluation licence terms:
  https://www.microsoft.com/en-us/evalcenter/evaluate-windows-11-enterprise
EOF
        local a=""
        if interactive; then read -r -p "Type 'accept' to accept them and download the ISO: " a || a=""; fi
        if [[ "$a" == accept ]]; then ACCEPT=1; setup_vm; return $?; fi
        echo "Not downloaded. Run again with --accept-windows-eval-licence, or --iso <path> for an ISO you have." >&2
        return 1 ;;
      iso-link) "$WINVM/fetch-iso.sh" --iso "$ISO" || return 1 ;;
      iso-download)
        local need free
        need="$(vm_disk_needed_gib 1)"
        mkdir -p "$VM_DATA"
        free=$(( $(df --output=avail -k "$VM_DATA" | tail -1) / 1024 / 1024 ))
        (( free >= need )) || { echo "only $free GiB free in $VM_DATA; ISO + base image need $need GiB" >&2; return 1; }
        "$WINVM/fetch-iso.sh" --accept-windows-eval-licence || return 1 ;;
      build|rebuild)
        echo "Building the Windows base image in $VM_DATA (~25 min, unattended; VNC 127.0.0.1:5975 to watch) ..."
        if [[ "$step" == rebuild ]]; then "$WINVM/build-base.sh" --force || return 1
        else "$WINVM/build-base.sh" || return 1; fi ;;
    esac
  done
}

# ─── Main ──
run_sudo_cmds() {
  local cmds=() line
  line="$(apt_install_line "${APT_PKGS[@]}")"
  [[ -n "$line" ]] && cmds+=("sudo apt-get update" "$line")
  cmds+=("${SUDO_CMDS[@]}")
  [[ ${#cmds[@]} -gt 0 ]] || return 0
  section "Needs root"
  printf '  %s\n' "${cmds[@]}"
  if ! have sudo; then echo "sudo is not available: run these as root, then this script again." >&2; return 1; fi
  if [[ $ASSUME_YES == 1 ]] || ask "Run these commands now?"; then
    local c
    for c in "${cmds[@]}"; do
      printf '%s$ %s%s\n' "$B" "$c" "$N"
      (IFS=' '; eval "$c") || { echo "failed: $c" >&2; return 1; }
    done
    if [[ $RELOGIN == 1 ]]; then
      echo "Group membership changed: log out and back in, then run this script again." >&2
      return 1
    fi
    return 0
  fi
  echo "Run them yourself (or this script with --yes), then run it again." >&2
  return 1
}

main() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --check) CHECK=1; shift ;;
      --yes) ASSUME_YES=1; shift ;;
      --no-windows-vm) WITH_VM=0; shift ;;
      --no-offline-binaries) WITH_OFFLINE=0; WITH_VM=0; WITH_SIGNING=0; shift ;;
      --no-signing) WITH_SIGNING=0; shift ;;
      --adopt-vm) ADOPT="${2:?--adopt-vm needs a directory}"; shift 2 ;;
      --iso) ISO="${2:?--iso needs a path}"; shift 2 ;;
      --accept-windows-eval-licence|--accept-windows-eval-license) ACCEPT=1; shift ;;
      --rebuild-vm) REBUILD=1; shift ;;
      -h|--help) usage; exit 0 ;;
      *) echo "unknown argument: $1" >&2; usage >&2; exit 2 ;;
    esac
  done
  if [[ $CHECK == 1 && ( -n "$ADOPT" || -n "$ISO" || $ACCEPT == 1 || $REBUILD == 1 ) ]]; then
    echo "--check changes nothing: it takes none of --adopt-vm / --iso / --accept-windows-eval-licence / --rebuild-vm" >&2
    exit 2
  fi
  if [[ ! -r /etc/os-release ]] || ! grep -qiE '^(ID|ID_LIKE)=.*(ubuntu|debian)' /etc/os-release; then
    echo "Written for Debian / Ubuntu; the package names below may differ on this system." >&2
  fi

  printf "${B}Deploy prerequisites for %s${N}\n" "$ROOT"
  check_system
  check_repo
  check_user
  [[ $WITH_SIGNING == 1 ]] && check_signing
  [[ $WITH_VM == 1 ]] && check_vm

  if [[ $CHECK == 1 ]]; then
    echo
    if [[ $FAILS -eq 0 ]]; then printf "${G}${B}Ready to deploy.${N}"; [[ $WARNS -gt 0 ]] && printf " ${Y}%d warning(s).${N}" "$WARNS"; echo; exit 0; fi
    printf "${R}${B}%d missing${N}" "$FAILS"; [[ $WARNS -gt 0 ]] && printf ", ${Y}%d warning(s)${N}" "$WARNS"
    printf ". Set up what can be done here with: %s\n" "$0"
    [[ $WITH_VM == 0 ]] && echo "(Windows VM left out: deploy with --skip-windows-smoke, or --skip-offline-binaries.)"
    [[ $WITH_OFFLINE == 1 && $WITH_SIGNING == 0 ]] && echo "(Signing left out: deploy with --skip-signing, or with your own OPENPAIRING_SIGN_COMMAND.)"
    exit 1
  fi

  run_sudo_cmds || exit 1
  # Re-read the system after an install (Node may have arrived).
  if [[ ${#APT_PKGS[@]} -gt 0 ]]; then hash -r; APT_PKGS=(); SUDO_CMDS=(); FAILS=0; WARNS=0; check_system >/dev/null; fi
  run_repo_setup || exit 1
  if [[ $WITH_SIGNING == 1 && $SIGN_TODO == 1 ]]; then
    printf '\n%s$ %s%s\n' "$B" "$SIGN_SETUP" "$N"
    "$SIGN_SETUP" || exit 1
  fi
  if [[ $WITH_VM == 1 ]]; then setup_vm || exit 1; fi

  echo
  echo "Checking again:"
  local again=(--check)
  [[ $WITH_OFFLINE == 0 ]] && again+=(--no-offline-binaries)
  [[ $WITH_OFFLINE == 1 && $WITH_VM == 0 ]] && again+=(--no-windows-vm)
  [[ $WITH_OFFLINE == 1 && $WITH_SIGNING == 0 ]] && again+=(--no-signing)
  exec "$0" "${again[@]}"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
