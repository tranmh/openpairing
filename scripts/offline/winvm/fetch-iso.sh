#!/usr/bin/env bash
# Put the Windows 11 Enterprise Evaluation ISO into the data directory (win11-eval.iso).
#   ./fetch-iso.sh --iso <path>                      use an ISO already on disk (linked, not copied)
#   ./fetch-iso.sh --accept-windows-eval-licence     download it from Microsoft (~7.7 GiB)
#   ./fetch-iso.sh --url                             only resolve the download link, print it and
#                                                    its size (a HEAD request; downloads nothing)
# Downloading means accepting Microsoft's evaluation licence terms
# (https://www.microsoft.com/en-us/evalcenter/evaluate-windows-11-enterprise): the flag says so,
# nothing accepts them for you. The download goes to <data dir>/downloads/ (never /tmp),
# resumes after an interruption, and must match the pinned SHA-256 (VM_ISO_SHA256).
set -euo pipefail
source "$(dirname "$0")/vm-common.sh"

ISO_SRC="" ACCEPT=0 URL_ONLY=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --iso) ISO_SRC="${2:?--iso needs a path}"; shift 2 ;;
    --accept-windows-eval-licence|--accept-windows-eval-license) ACCEPT=1; shift ;;
    --url) URL_ONLY=1; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) die "unknown argument: $1" ;;
  esac
done

hash_hint() {
  cat >&2 <<EOF
  Microsoft replaces the evaluation ISO now and then, and the pinned hash then no longer
  matches. Check the file's hash against the one Microsoft publishes for
  "Windows 11 Enterprise Evaluation x64 English (United States)" on
  $VM_ISO_LICENCE_URL
  If they agree, use it with:  VM_ISO_SHA256=<its hash> $0 …  (and build-base.sh likewise),
  then update the pin in scripts/offline/winvm/vm-common.sh and README.md in a commit.
EOF
}

# resolve_iso_url: the final URL behind the fwlink, and its size, without downloading it.
resolve_iso_url() {
  curl -fsSIL --max-time 60 -o /dev/null -w '%{url_effective} %header{content-length}\n' "$VM_ISO_URL"
}

if [[ $URL_ONLY == 1 ]]; then
  resolve_iso_url
  exit 0
fi

mkdir -p "$VM_DATA"
if [[ -e "$VM_ISO" && -z "$ISO_SRC" ]]; then
  log "$VM_ISO is there; checking its SHA-256 (a minute)"
  echo "$VM_ISO_SHA256  $VM_ISO" | sha256sum -c --status || { echo "error: $VM_ISO does not match the pinned SHA-256 $VM_ISO_SHA256" >&2; hash_hint; exit 1; }
  log "ISO ok"
  exit 0
fi

if [[ -n "$ISO_SRC" ]]; then
  ISO_SRC="$(realpath -e "$ISO_SRC")" || die "no such file: $ISO_SRC"
  if [[ -e "$VM_ISO" && ! -L "$VM_ISO" && "$(realpath -e "$VM_ISO")" != "$ISO_SRC" ]]; then
    die "$VM_ISO is a file of its own; not replacing it with a link (move it away first)"
  fi
  log "checking the SHA-256 of $ISO_SRC (a minute)"
  echo "$VM_ISO_SHA256  $ISO_SRC" | sha256sum -c --status || { echo "error: $ISO_SRC does not match the pinned SHA-256 $VM_ISO_SHA256" >&2; hash_hint; exit 1; }
  ln -sfn "$ISO_SRC" "$VM_ISO"
  log "linked $VM_ISO -> $ISO_SRC (the file is only read)"
  exit 0
fi

if [[ $ACCEPT != 1 ]]; then
  die "downloading the Windows 11 Enterprise Evaluation means accepting Microsoft's evaluation
  licence terms ($VM_ISO_LICENCE_URL). Read them, then run
  $0 --accept-windows-eval-licence      or use an ISO you have:  $0 --iso <path>"
fi

read -r url size < <(resolve_iso_url) || die "could not resolve $VM_ISO_URL"
[[ "$url" == https://* ]] || die "unexpected download link: $url"
log "download: $url (${size:-?} bytes)"
mkdir -p "$VM_DOWNLOADS"
free=$(( $(df --output=avail -k "$VM_DOWNLOADS" | tail -1) * 1024 ))
have=0; [[ -f "$VM_DOWNLOADS/win11-eval.iso.part" ]] && have=$(stat -c %s "$VM_DOWNLOADS/win11-eval.iso.part")
if [[ -n "${size:-}" ]] && (( free < size - have + 2 * 1024 * 1024 * 1024 )); then
  die "not enough free disk in $VM_DOWNLOADS: $(( free / 1024 / 1024 )) MiB free, the ISO needs $(( (size - have) / 1024 / 1024 )) MiB more (plus ~17 GiB for the base image later)"
fi
curl -fL --retry 5 --retry-delay 10 -C - -o "$VM_DOWNLOADS/win11-eval.iso.part" "$url"
log "checking the SHA-256 (a minute)"
if ! echo "$VM_ISO_SHA256  $VM_DOWNLOADS/win11-eval.iso.part" | sha256sum -c --status; then
  echo "error: the downloaded ISO ($VM_DOWNLOADS/win11-eval.iso.part, $(sha256sum "$VM_DOWNLOADS/win11-eval.iso.part" | cut -d' ' -f1)) does not match the pinned SHA-256 $VM_ISO_SHA256" >&2
  hash_hint
  exit 1
fi
mv -f "$VM_DOWNLOADS/win11-eval.iso.part" "$VM_DOWNLOADS/win11-eval.iso"
ln -sfn "$VM_DOWNLOADS/win11-eval.iso" "$VM_ISO"
log "ISO ready: $VM_ISO"
