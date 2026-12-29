#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# make doctor — check this machine for everything the Makefile targets need,
# with a hint per missing piece. Read-only: it never installs or changes
# anything.
#
# Exit code: 0 when nothing required is missing (warnings allowed), 1 otherwise.
# ──────────────────────────────────────────────────────────
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

MIN_NODE_MAJOR=22 # matches the Dockerfile's node:22 base image
NPM_MAJOR=11      # the npm that writes package-lock.json (keeps its "libc" fields)

if [ -t 1 ]; then
  G=$'\033[32m' Y=$'\033[33m' R=$'\033[31m' B=$'\033[1m' D=$'\033[2m' N=$'\033[0m'
else
  G="" Y="" R="" B="" D="" N=""
fi

FAILS=0
WARNS=0

ok()   { printf "  ${G}✔${N} %s\n" "$1"; }
fail() { printf "  ${R}✘${N} %s\n      ${D}→ %s${N}\n" "$1" "$2"; FAILS=$((FAILS + 1)); }
warn() { printf "  ${Y}!${N} %s\n      ${D}→ %s${N}\n" "$1" "$2"; WARNS=$((WARNS + 1)); }
section() { printf "\n${B}%s${N}\n" "$1"; }
have() { command -v "$1" >/dev/null 2>&1; }

# port_open HOST PORT — plain bash TCP probe, no nc/ss needed
port_open() { (exec 3<>"/dev/tcp/$1/$2") >/dev/null 2>&1; }

# Value of KEY in .env (first match, quotes stripped), empty if absent.
env_value() {
  [ -f .env ] || return 0
  sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | head -1 | sed 's/^["'\'']//; s/["'\'']$//'
}

PREREQS_HINT="run: make prereqs  (Ubuntu: installs every system package)"

# ─── System tools ────────────────────────────────────────

section "System tools"

for tool in git make curl tar unzip; do
  if have "$tool"; then ok "$tool"; else fail "$tool not found" "$PREREQS_HINT  — or: sudo apt install $tool"; fi
done

if have node; then
  ver="$(node -v 2>/dev/null)"
  major="${ver#v}"; major="${major%%.*}"
  if [ "${major:-0}" -ge "$MIN_NODE_MAJOR" ] 2>/dev/null; then
    ok "node $ver"
  else
    fail "node $ver is too old (need ≥ $MIN_NODE_MAJOR)" "$PREREQS_HINT  — or: sudo apt install nodejs"
  fi
else
  fail "node not found" "$PREREQS_HINT  — or: sudo apt install nodejs npm"
fi

if have npm && have npx; then
  npm_ver="$(npm -v 2>/dev/null)"
  if [ "${npm_ver%%.*}" = "$NPM_MAJOR" ]; then
    ok "npm $npm_ver"
  else
    warn "npm $npm_ver (the lockfile is written by npm $NPM_MAJOR; others rewrite it on npm install)" \
         "$PREREQS_HINT  — or: sudo npm install -g npm@$NPM_MAJOR"
  fi
else
  fail "npm / npx not found" "$PREREQS_HINT  — or: sudo apt install npm"
fi

java_bin="$(env_value JAVA_PATH)"; java_bin="${java_bin:-java}"
# JaVaFo compiles its daemon on first use with the javac next to $JAVA_PATH
# (src/lib/pairing/javafo-engine.ts), so a JRE alone is not enough.
javac_bin="${java_bin%java}javac"
if have "$java_bin" && "$java_bin" -version >/dev/null 2>&1; then
  ok "java ($("$java_bin" -version 2>&1 | head -1))"
  if have "$javac_bin"; then
    ok "javac ($("$javac_bin" -version 2>&1 | head -1))"
  else
    fail "javac not found: a Java runtime is installed, but JaVaFo compiles its daemon and needs a JDK" \
         "$PREREQS_HINT  — or: sudo apt install default-jdk-headless"
  fi
else
  fail "java not found (the JaVaFo pairing engine needs a JDK)" "$PREREQS_HINT  — or: sudo apt install default-jdk-headless"
fi

# ─── Docker ──────────────────────────────────────────────

section "Docker (PostgreSQL + MinIO)"

if ! have docker; then
  fail "docker not found" "$PREREQS_HINT  — or: sudo apt install docker.io docker-compose-v2"
else
  ok "docker $(docker --version 2>/dev/null | sed 's/^Docker version //; s/,.*//')"

  if docker compose version >/dev/null 2>&1; then
    ok "docker compose $(docker compose version --short 2>/dev/null)"
  else
    fail "docker compose plugin not found" "$PREREQS_HINT  — or: sudo apt install docker-compose-v2"
  fi

  if docker info >/dev/null 2>&1; then
    ok "docker daemon reachable"
  else
    err="$(docker info 2>&1 >/dev/null | tail -1)"
    if printf '%s' "$err" | grep -qi "permission denied"; then
      if id -nG "$USER" 2>/dev/null | tr ' ' '\n' | grep -qx docker && ! id -nG | tr ' ' '\n' | grep -qx docker; then
        fail "no access to the docker socket: you are in the docker group, but this session predates it" \
             "log out and back in (or reboot); for this terminal only: newgrp docker"
      else
        fail "no access to the docker socket: you are not in the docker group" \
             "sudo usermod -aG docker $USER, then log out and back in"
      fi
    elif printf '%s' "$err" | grep -qiE "cannot connect|is the docker daemon running|no such file"; then
      fail "docker daemon not running" "sudo systemctl enable --now docker"
    else
      fail "docker daemon not reachable: $err" "check: sudo systemctl status docker"
    fi
  fi
fi

# ─── Project setup ───────────────────────────────────────

section "Project setup"

if [ -f .env ]; then ok ".env"; else fail ".env missing" "make env  (copies .env.example)"; fi

if [ -d node_modules ] && [ -x node_modules/.bin/next ]; then
  if [ package-lock.json -nt node_modules/.package-lock.json ] 2>/dev/null; then
    warn "node_modules older than package-lock.json" "make install"
  else
    ok "node_modules"
  fi
else
  fail "node_modules missing" "make install"
fi

if [ -f src/generated/prisma/client.ts ]; then
  if [ -n "$(find prisma -name '*.prisma' -newer src/generated/prisma/client.ts 2>/dev/null | head -1)" ]; then
    warn "Prisma client older than the schema" "make generate"
  else
    ok "Prisma client generated"
  fi
else
  fail "Prisma client not generated" "make generate"
fi

bbp="$(env_value BBP_PAIRINGS_PATH)"; bbp="${bbp:-bin/bbpPairings}"
if [ -x "$bbp" ]; then ok "bbpPairings ($bbp)"; else fail "bbpPairings missing ($bbp)" "make engines"; fi

jfo="$(env_value JAVAFO_PATH)"; jfo="${jfo:-bin/javafo.jar}"
if [ -f "$jfo" ]; then ok "JaVaFo ($jfo)"; else fail "JaVaFo missing ($jfo)" "make engines"; fi

pw_dir="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
if compgen -G "$pw_dir/chromium-*" >/dev/null 2>&1; then
  ok "Playwright Chromium"
else
  warn "Playwright Chromium not installed (only make e2e / e2e-ui need it)" "make browsers"
fi

# ─── Services ────────────────────────────────────────────

section "Services"

db_url="$(env_value DATABASE_URL)"
db_url="${db_url:-postgresql://openpairing2:openpairing2_dev@localhost:5432/openpairing2}"
db_hostport="$(printf '%s' "$db_url" | sed -E 's#^[a-z]+://([^@/]*@)?([^/?]+).*#\2#')"
db_host="${db_hostport%%:*}"
db_port="${db_hostport##*:}"; [ "$db_port" = "$db_hostport" ] && db_port=5432
if port_open "$db_host" "$db_port"; then
  ok "PostgreSQL reachable at $db_host:$db_port"
else
  fail "PostgreSQL not reachable at $db_host:$db_port" "make up  (then: make migrate-deploy, make seed)"
fi

s3="$(env_value S3_ENDPOINT)"
driver="$(env_value STORAGE_DRIVER)"
if [ "$driver" = filesystem ]; then
  ok "image storage: filesystem (STORAGE_DRIVER=filesystem, MinIO not needed)"
elif [ -n "$s3" ] && { [ "$driver" = s3 ] || [ -n "$(env_value S3_BUCKET)" ]; }; then
  s3_hostport="$(printf '%s' "$s3" | sed -E 's#^[a-z]+://([^/]+).*#\1#')"
  s3_host="${s3_hostport%%:*}"
  s3_port="${s3_hostport##*:}"; [ "$s3_port" = "$s3_hostport" ] && s3_port=80
  if port_open "$s3_host" "$s3_port"; then
    ok "MinIO / S3 reachable at $s3_host:$s3_port"
  else
    warn "MinIO / S3 not reachable at $s3_host:$s3_port (tournament image uploads will fail)" \
         "make up — if MinIO cannot start, set STORAGE_DRIVER=filesystem in .env"
  fi
else
  ok "S3 not configured (images use the filesystem driver)"
fi

# ─── Summary ─────────────────────────────────────────────

echo
if [ "$FAILS" -eq 0 ]; then
  printf "${G}${B}All required prerequisites present.${N}"
  [ "$WARNS" -gt 0 ] && printf " ${Y}%d warning(s).${N}" "$WARNS"
  echo
  exit 0
fi
printf "${R}${B}%d problem(s)${N}" "$FAILS"
[ "$WARNS" -gt 0 ] && printf ", ${Y}%d warning(s)${N}" "$WARNS"
printf ". Fix them in the order above, then run: make doctor\n"
exit 1
