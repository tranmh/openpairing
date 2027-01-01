#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# make prereqs — install the system packages OpenPairing2 needs on Ubuntu
# (written for 26.04 LTS; works on any release whose nodejs package is ≥ 22).
#
# Installs: git, make, curl, tar, unzip, Node.js + npm 11, a JDK (JaVaFo
# compiles its daemon with javac on first use), Docker + the compose plugin,
# and the system libraries Playwright's Chromium needs. Adds you to the docker group and enables the daemon.
#
# Idempotent: safe to run again. Uses sudo for the system parts; everything
# project-local (npm ci, engines, Prisma, browsers) is `make setup`.
# ──────────────────────────────────────────────────────────
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

MIN_NODE_MAJOR=22
# npm 11 is what writes package-lock.json (it keeps the "libc" fields of
# Next's native packages; npm 9/10 drop them and churn the lockfile).
NPM_MAJOR=11

step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

if [ ! -r /etc/os-release ] || ! grep -qiE '^(ID|ID_LIKE)=.*(ubuntu|debian)' /etc/os-release; then
  echo "make prereqs supports Ubuntu (and Debian derivatives) only." >&2
  echo "Install by hand: git make curl unzip, Node.js ≥ $MIN_NODE_MAJOR + npm, a Java runtime, Docker + compose." >&2
  exit 1
fi
. /etc/os-release
echo "Detected: ${PRETTY_NAME:-$ID}"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  have sudo || { echo "sudo is required (or run as root)." >&2; exit 1; }
  SUDO="sudo"
fi
TARGET_USER="${SUDO_USER:-$USER}"

step "apt update"
$SUDO apt-get update

# ─── Base tools + Java ───────────────────────────────────

step "Base tools and Java (JDK: JaVaFo compiles its daemon with javac)"
$SUDO apt-get install -y --no-install-recommends \
  ca-certificates git make curl tar unzip default-jdk-headless

# ─── Node.js ─────────────────────────────────────────────

step "Node.js + npm"
node_major() { node -v 2>/dev/null | sed 's/^v//; s/\..*//'; }
if have node && [ "$(node_major)" -ge "$MIN_NODE_MAJOR" ] && have npm; then
  echo "node $(node -v) / npm $(npm -v) already installed — keeping them."
else
  candidate="$(apt-cache policy nodejs | sed -n 's/^ *Candidate: *//p' | sed 's/^[0-9]*://; s/\..*//')"
  if [ -n "$candidate" ] && [ "$candidate" != "(none)" ] && [ "$candidate" -ge "$MIN_NODE_MAJOR" ] 2>/dev/null; then
    $SUDO apt-get install -y nodejs npm
  else
    echo "This release's nodejs package is ${candidate:-unavailable}, need ≥ $MIN_NODE_MAJOR." >&2
    echo "Install Node.js $MIN_NODE_MAJOR from https://nodejs.org (or NodeSource), then run make prereqs again." >&2
    exit 1
  fi
fi

step "npm $NPM_MAJOR"
npm_major() { npm -v 2>/dev/null | sed 's/\..*//'; }
npm_new=0
if [ "$(npm_major)" = "$NPM_MAJOR" ]; then
  echo "npm $(npm -v) already installed — keeping it."
else
  # Installs to /usr/local/bin, ahead of the distro's /usr/bin/npm on PATH.
  $SUDO npm install -g "npm@$NPM_MAJOR"
  hash -r
  npm_new=1
fi
# Debian's npm copies its builtin npmrc into the npm it installs, with a key
# npm 11 no longer knows ("Unknown builtin config globalignorefile" on every
# run). Drop that key; keep the rest (prefix, globalconfig).
builtin_rc="$(npm root -g 2>/dev/null)/npm/npmrc"
if [ -f "$builtin_rc" ] && grep -q '^globalignorefile=' "$builtin_rc"; then
  $SUDO sed -i '/^globalignorefile=/d' "$builtin_rc"
fi
if [ "$npm_new" -eq 1 ]; then
  echo "npm $(npm -v) installed (open a new shell if 'npm -v' still shows the old one)."
fi

# ─── Docker ──────────────────────────────────────────────

step "Docker + compose"
if dpkg -s docker-ce >/dev/null 2>&1; then
  # Docker's own repo (docker.com) is in use; docker.io would conflict with it.
  echo "docker-ce (docker.com repository) installed — keeping it."
  dpkg -s docker-compose-plugin >/dev/null 2>&1 || $SUDO apt-get install -y docker-compose-plugin
elif have docker && docker compose version >/dev/null 2>&1; then
  echo "docker $(docker --version | sed 's/^Docker version //; s/,.*//') with compose already installed — keeping it."
else
  $SUDO apt-get install -y docker.io docker-compose-v2
fi

if have systemctl && [ -d /run/systemd/system ]; then
  $SUDO systemctl enable --now docker
fi

NEW_GROUP=0
getent group docker >/dev/null || $SUDO groupadd docker
if ! id -nG "$TARGET_USER" | tr ' ' '\n' | grep -qx docker; then
  $SUDO usermod -aG docker "$TARGET_USER"
  NEW_GROUP=1
  echo "Added $TARGET_USER to the docker group."
elif ! id -nG | tr ' ' '\n' | grep -qx docker; then
  NEW_GROUP=1 # in the group, but this login session predates it
fi

# ─── Playwright system libraries ─────────────────────────

step "System libraries for Playwright Chromium (e2e)"
# Ask the Playwright version the repo pins, so the library list matches the
# browser `make browsers` will download. Works before `npm ci`.
pw_version="$(sed -n 's/.*"@playwright\/test": *"[\^~]\{0,1\}\([0-9][^"]*\)".*/\1/p' package.json | head -1)"
if [ -x node_modules/.bin/playwright ]; then
  pw=("$(pwd)/node_modules/.bin/playwright")
else
  pw=(npx -y "playwright@${pw_version:-latest}")
fi
# Playwright 1.59 has no package list for Ubuntu ≥ 25 ("Cannot install
# dependencies for ubuntu26.04"); the 24.04 list installs fine there. Retry
# with it only when the plain call fails, so a newer Playwright uses its own.
pw_fallback="ubuntu24.04-$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')"
if ! $SUDO env "PATH=$PATH" "${pw[@]}" install-deps chromium; then
  if [ "${ID:-}" = ubuntu ] && [ "${VERSION_ID%%.*}" -ge 25 ] 2>/dev/null; then
    echo "Retrying with the Ubuntu 24.04 package list (PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=$pw_fallback)"
    $SUDO env "PATH=$PATH" "PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=$pw_fallback" "${pw[@]}" install-deps chromium
  else
    exit 1
  fi
fi

# ─── Done ────────────────────────────────────────────────

printf '\n\033[1;32mSystem prerequisites installed.\033[0m\n'
if [ "$NEW_GROUP" -eq 1 ]; then
  printf '\033[33mDocker access needs a new login session: log out and back in\n'
  printf '(or, for this terminal only: newgrp docker).\033[0m\n'
fi
echo "Next: make setup   (then: make doctor)"
