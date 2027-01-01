#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Signs one offline binary — the command behind OPENPAIRING_SIGN_COMMAND
# (scripts/offline/package-binary.ts calls `<command> <file> <target>`;
# docs/plans/offline-single-binary.md, "Code signing").
#
#   scripts/offline/sign.sh <file> <target>            sign, then verify
#   scripts/offline/sign.sh --verify <file> <target>   only verify (deploy.sh, tests)
#
# The key pair: ${OPENPAIRING_SIGN_DIR:-$HOME/.config/openpairing/signing}/
# codesign.key + codesign.crt (scripts/offline/sign-setup.sh creates them).
#
# win-x64    Authenticode, embedded: `osslsigncode sign` (SHA-256, -n OpenPairing,
#            -i https://openpairing.org) into a temporary file beside <file>, which
#            replaces <file> only after `osslsigncode verify -CAfile codesign.crt`
#            passed on it.
#            No timestamp by default (a timestamp server is an outside service,
#            asked on every build): without one the signature is valid only while
#            the certificate is — after its expiry Windows shows the file as
#            invalidly signed. OPENPAIRING_SIGN_TIMESTAMP_URL=<RFC 3161 URL> adds one.
# linux-x64  ELF has no embedded signature: a detached one, <file>.sig
#            (`openssl dgst -sha256 -sign`, raw RSA PKCS#1 v1.5 over SHA-256),
#            verified with the certificate's public key before it is kept.
#
# Both targets: the public certificate is copied beside <file> as
# openpairing-codesign.crt (checked to hold no private key) — the packager
# ships it with the release, so a user can verify the Linux file:
#   openssl dgst -sha256 -verify <(openssl x509 -in openpairing-codesign.crt -pubkey -noout) \
#     -signature <file>.sig <file>
#
# Any other target, a missing key / certificate / tool, a failed verify:
# exit 1 with a one-line reason on stderr (usage errors: exit 2).
# ──────────────────────────────────────────────────────────
set -euo pipefail

CERT_NAME="openpairing-codesign.crt"
SIGN_DIR="${OPENPAIRING_SIGN_DIR:-$HOME/.config/openpairing/signing}"
KEY="$SIGN_DIR/codesign.key"
CRT="$SIGN_DIR/codesign.crt"

die() { echo "sign.sh: $*" >&2; exit 1; }
usage() { echo "usage: sign.sh [--verify] <file> <win-x64|linux-x64>" >&2; exit 2; }
need_tool() { command -v "$1" >/dev/null 2>&1 || die "$1 is not installed (sudo apt-get install -y $1; scripts/bootstrap-deploy.sh lists what signing needs)"; }

mode=sign
if [[ "${1:-}" == --verify ]]; then mode=verify; shift; fi
[[ $# -eq 2 ]] || usage
file="$1"
target="$2"
case "$target" in
  win-x64|linux-x64) ;;
  *) die "unknown target '$target' (win-x64 or linux-x64)" ;;
esac
[[ -f "$file" ]] || die "no such file: $file"

need_tool openssl
[[ "$target" == win-x64 ]] && need_tool osslsigncode
[[ -f "$CRT" ]] || die "no certificate $CRT (create the key pair: scripts/offline/sign-setup.sh)"
if [[ "$mode" == sign ]]; then
  [[ -f "$KEY" ]] || die "no private key $KEY (create the key pair: scripts/offline/sign-setup.sh)"
fi
openssl x509 -in "$CRT" -noout 2>/dev/null || die "$CRT is not a PEM certificate"
! grep -q "PRIVATE KEY" "$CRT" || die "$CRT contains a private key — refusing (the certificate is shipped to every user)"

dir="$(dirname -- "$file")"
work=""
cleanup() {
  if [[ -n "$work" && -d "$work" ]]; then
    find "$work" -mindepth 1 -maxdepth 1 -type f -delete
    rmdir -- "$work"
  fi
}
trap cleanup EXIT

# verify_pe <exe>: Authenticode against our certificate (and nothing else as the trust anchor).
verify_pe() {
  local out
  if ! out="$(osslsigncode verify -CAfile "$CRT" -in "$1" 2>&1)"; then
    die "Authenticode verification of $1 failed: $(grep -m1 -iE 'MISMATCH|failed|error|No signature' <<<"$out" || echo 'see osslsigncode verify')"
  fi
  grep -q "^Signature verification: ok" <<<"$out" || die "Authenticode verification of $1 did not report 'Signature verification: ok'"
}

# verify_detached <file> <sig>
verify_detached() {
  [[ -f "$2" ]] || die "no detached signature $2"
  openssl x509 -in "$CRT" -pubkey -noout >"$work/pub.pem" || die "cannot read the public key of $CRT"
  openssl dgst -sha256 -verify "$work/pub.pem" -signature "$2" "$1" >/dev/null 2>&1 \
    || die "the detached signature $2 does not verify against $1 with $CRT"
}

# The shipped copy of the certificate beside <file>: must be ours, byte for byte.
check_shipped_cert() {
  local shipped="$dir/$CERT_NAME"
  [[ -e "$shipped" ]] || return 0
  cmp -s -- "$shipped" "$CRT" || die "$shipped differs from $CRT (a certificate of another key pair would be shipped)"
}

if [[ "$mode" == verify ]]; then
  work="$(mktemp -d "${TMPDIR:-/tmp}/openpairing-verify-XXXXXX")"
  case "$target" in
    win-x64) verify_pe "$file" ;;
    linux-x64) verify_detached "$file" "$file.sig" ;;
  esac
  check_shipped_cert
  echo "sign.sh: $(basename -- "$file"): signature ok ($target)"
  exit 0
fi

# Beside <file>: the signed result replaces it with a rename on one file system.
work="$(mktemp -d "$dir/.sign-XXXXXX")"
case "$target" in
  win-x64)
    out="$work/signed.exe"
    args=(sign -certs "$CRT" -key "$KEY" -h sha256 -n OpenPairing -i https://openpairing.org)
    if [[ -n "${OPENPAIRING_SIGN_TIMESTAMP_URL:-}" ]]; then args+=(-ts "$OPENPAIRING_SIGN_TIMESTAMP_URL"); fi
    args+=(-in "$file" -out "$out")
    log="$(osslsigncode "${args[@]}" 2>&1)" || die "osslsigncode sign failed: $(tail -n1 <<<"$log")"
    verify_pe "$out"
    chmod --reference="$file" -- "$out"
    mv -f -- "$out" "$file"
    ;;
  linux-x64)
    sig="$work/detached.sig"
    openssl dgst -sha256 -sign "$KEY" -out "$sig" "$file" 2>/dev/null || die "openssl could not sign $file with $KEY"
    verify_detached "$file" "$sig"
    chmod 644 -- "$sig"
    mv -f -- "$sig" "$file.sig"
    ;;
esac

# The public certificate beside the file (the private key is never copied).
cp -- "$CRT" "$work/cert.crt"
chmod 644 -- "$work/cert.crt"
mv -f -- "$work/cert.crt" "$dir/$CERT_NAME"
echo "sign.sh: $(basename -- "$file"): signed and verified ($target$([[ "$target" == linux-x64 ]] && echo ", detached $(basename -- "$file").sig"))"
