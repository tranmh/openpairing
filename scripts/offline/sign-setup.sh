#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# The code-signing key pair of the offline binaries
# (docs/plans/offline-single-binary.md, "Code signing").
#
#   scripts/offline/sign-setup.sh            create the key pair when missing (never overwrites)
#   scripts/offline/sign-setup.sh --check    change nothing; exit 0 = ready to sign, 1 = not
#
# Where: ${OPENPAIRING_SIGN_DIR:-$HOME/.config/openpairing/signing} (mode 700),
#   codesign.key  the private key (RSA 3072, mode 600) — never leaves this directory
#   codesign.crt  the self-signed certificate (public; shipped beside the binaries)
# The directory must lie outside the repository (its working trees included):
# nothing of the key pair is ever written into a checkout, so no .gitignore
# can be bypassed by accident.
#
# The certificate: self-signed, SHA-256, subject "CN=OpenPairing (self-signed),
# O=OpenPairing", basicConstraints CA:FALSE, keyUsage digitalSignature,
# extendedKeyUsage codeSigning, 10 years. Self-signed means Windows does not
# trust it: SmartScreen and the "unknown publisher" dialog stay (the download
# page keeps its hint). For a certificate from a public CA see the plan.
#
# --check: the tools (openssl, osslsigncode), both files, their modes, the key
# matches the certificate, the certificate is a code-signing one and is valid
# for at least another CHECK_DAYS days — a Windows signature without a
# timestamp stops being valid when the certificate expires, so a release
# signed shortly before that would soon show as invalidly signed. Rotate: move
# the directory away, run this script, deploy (see the plan).
# ──────────────────────────────────────────────────────────
set -euo pipefail

CHECK_DAYS=90
VALID_DAYS=3650
SUBJECT_CN="OpenPairing (self-signed)"
SUBJECT_O="OpenPairing"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ROOT="$(cd "$SCRIPT_DIR/../.." && pwd -P)"
SIGN_DIR="${OPENPAIRING_SIGN_DIR:-$HOME/.config/openpairing/signing}"
KEY="$SIGN_DIR/codesign.key"
CRT="$SIGN_DIR/codesign.crt"

die() { echo "sign-setup: $*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# The checkouts of this repository: this one and the primary checkout of a
# worktree (git's common directory). Empty entries when git is unavailable.
checkouts() {
  echo "$ROOT"
  local common
  if common="$(git -C "$ROOT" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)"; then
    dirname "$common"
  fi
}

# inside_checkout <dir>: 0 when <dir> (resolved as far as it exists) lies in a checkout.
inside_checkout() {
  local dir resolved c
  dir="$1"
  resolved="$(realpath -m -- "$dir")"
  while IFS= read -r c; do
    [[ -n "$c" ]] || continue
    c="$(realpath -m -- "$c")"
    if [[ "$resolved" == "$c" || "$resolved" == "$c"/* ]]; then return 0; fi
  done < <(checkouts)
  return 1
}

[[ "$SIGN_DIR" == /* ]] || die "OPENPAIRING_SIGN_DIR must be an absolute path: $SIGN_DIR"
if inside_checkout "$SIGN_DIR"; then
  die "refusing $SIGN_DIR: the key pair must live outside the repository (set OPENPAIRING_SIGN_DIR elsewhere)"
fi

fingerprint() { openssl x509 -in "$CRT" -noout -fingerprint -sha256 | sed 's/^[^=]*=//'; }

# ─── --check ──
check() {
  local problems=0
  say_ok() { echo "ok       $*"; }
  say_bad() { echo "problem  $*"; problems=$((problems + 1)); }
  local t
  for t in openssl osslsigncode; do
    if have "$t"; then say_ok "$t installed"; else say_bad "$t is not installed (sudo apt-get install -y $t)"; fi
  done
  if [[ ! -d "$SIGN_DIR" ]]; then
    say_bad "no signing directory $SIGN_DIR (create the key pair: scripts/offline/sign-setup.sh)"
    return 1
  fi
  if [[ "$(stat -c %a "$SIGN_DIR")" != 700 ]]; then say_bad "$SIGN_DIR has mode $(stat -c %a "$SIGN_DIR"), expected 700 (chmod 700 $SIGN_DIR)"; fi
  if [[ ! -f "$KEY" || ! -f "$CRT" ]]; then
    [[ -f "$KEY" ]] || say_bad "no private key $KEY"
    [[ -f "$CRT" ]] || say_bad "no certificate $CRT"
    echo "         (both missing: scripts/offline/sign-setup.sh creates them; one missing: restore it from your backup, or move $SIGN_DIR away and create a new pair)"
    return 1
  fi
  if [[ "$(stat -c %a "$KEY")" != 600 ]]; then say_bad "$KEY has mode $(stat -c %a "$KEY"), expected 600 (chmod 600 $KEY)"; fi
  have openssl || return 1
  if ! openssl x509 -in "$CRT" -noout 2>/dev/null; then say_bad "$CRT is not a PEM certificate"; return 1; fi
  if grep -q "PRIVATE KEY" "$CRT"; then say_bad "$CRT contains a private key: it is shipped to every user — keep only the certificate in it"; fi
  local key_pub crt_pub
  key_pub="$(openssl pkey -in "$KEY" -pubout 2>/dev/null)" || { say_bad "$KEY is not a readable private key (encrypted keys are not supported)"; return 1; }
  crt_pub="$(openssl x509 -in "$CRT" -pubkey -noout)"
  if [[ "$key_pub" == "$crt_pub" ]]; then say_ok "the key matches the certificate"; else say_bad "$KEY does not belong to $CRT"; fi
  if openssl x509 -in "$CRT" -noout -ext extendedKeyUsage 2>/dev/null | grep -q "Code Signing"; then
    say_ok "code-signing certificate: $(openssl x509 -in "$CRT" -noout -subject -nameopt RFC2253 | sed 's/^subject=//')"
  else
    say_bad "$CRT has no extendedKeyUsage codeSigning"
  fi
  local end
  end="$(openssl x509 -in "$CRT" -noout -enddate | sed 's/^notAfter=//')"
  if ! openssl x509 -in "$CRT" -noout -checkend 0 >/dev/null; then
    say_bad "the certificate expired on $end (rotate: move $SIGN_DIR away, run scripts/offline/sign-setup.sh)"
  elif ! openssl x509 -in "$CRT" -noout -checkend $((CHECK_DAYS * 86400)) >/dev/null; then
    say_bad "the certificate expires on $end, within $CHECK_DAYS days: an untimestamped Windows signature ends with it (rotate: move $SIGN_DIR away, run scripts/offline/sign-setup.sh)"
  else
    say_ok "valid until $end"
  fi
  say_ok "SHA-256 fingerprint $(fingerprint)"
  [[ $problems -eq 0 ]]
}

# ─── create ──
create() {
  have openssl || die "openssl is not installed (sudo apt-get install -y openssl)"
  if [[ -e "$KEY" && -e "$CRT" ]]; then
    echo "The key pair exists already (left unchanged): $SIGN_DIR"
    echo "Certificate SHA-256 fingerprint: $(fingerprint)"
    return 0
  fi
  if [[ -e "$KEY" || -e "$CRT" ]]; then
    die "only one of codesign.key / codesign.crt exists in $SIGN_DIR — refusing to overwrite it. Restore the other from your backup, or move $SIGN_DIR away and run this again for a new pair."
  fi
  umask 077
  mkdir -p -- "$SIGN_DIR"
  chmod 700 -- "$SIGN_DIR"
  local cnf key_tmp crt_tmp
  cnf="$(mktemp "$SIGN_DIR/.req-XXXXXX.cnf")"
  key_tmp="$(mktemp "$SIGN_DIR/.key-XXXXXX")"
  crt_tmp="$(mktemp "$SIGN_DIR/.crt-XXXXXX")"
  # shellcheck disable=SC2064 # expand the names now
  trap "rm -f -- '$cnf' '$key_tmp' '$crt_tmp'" EXIT
  # An own config: the system's openssl.cnf would add CA extensions to a -x509 request.
  cat >"$cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
x509_extensions = ext
[dn]
CN = $SUBJECT_CN
O = $SUBJECT_O
[ext]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = codeSigning
subjectKeyIdentifier = hash
EOF
  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out "$key_tmp" 2>/dev/null
  openssl req -x509 -new -key "$key_tmp" -sha256 -days "$VALID_DAYS" -config "$cnf" -out "$crt_tmp"
  chmod 600 -- "$key_tmp"
  chmod 644 -- "$crt_tmp"
  # No overwrite even under a race: link(2) fails on an existing name.
  ln -- "$key_tmp" "$KEY" || die "$KEY appeared meanwhile — not overwritten"
  ln -- "$crt_tmp" "$CRT" || die "$CRT appeared meanwhile — not overwritten"
  echo "Created the self-signed code-signing key pair in $SIGN_DIR"
  echo "  codesign.key  private key (mode 600) — back it up, never share it"
  echo "  codesign.crt  certificate: $(openssl x509 -in "$CRT" -noout -subject -nameopt RFC2253 | sed 's/^subject=//'), until $(openssl x509 -in "$CRT" -noout -enddate | sed 's/^notAfter=//')"
  echo "Certificate SHA-256 fingerprint: $(fingerprint)"
}

case "${1:-}" in
  --check) check ;;
  "") create ;;
  -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//' ;;
  *) echo "usage: $0 [--check]" >&2; exit 2 ;;
esac
