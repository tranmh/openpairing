#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# The server side of shipping the offline binaries
# (docs/plans/offline-single-binary.md, Phase 2b). scripts/deploy.sh pipes
# this file to the server (`ssh … bash -s -- <command> …`), so the server
# needs nothing from the repo checkout, and the test
# (scripts/__tests__/deploy-offline-downloads.test.sh) runs the very same
# file locally.
#
# Layout of <downloads> (= ${REMOTE_PATH}/downloads, mounted read-only into
# Caddy and the app; never renamed itself — a bind mount pins the directory):
#
#   current -> <release>         the release Caddy serves under /downloads/*
#   <release>/                   the two binaries, manifest.json, SHA256SUMS; a
#                                signed release also the Linux file's detached
#                                signature (<name>.sig) and openpairing-codesign.crt
#   .new-<release>/              an upload in progress (hidden; Caddy serves
#                                only current/)
#   .openpairing-downloads       the marker: this directory is ours (prepare
#                                writes it; commit refuses a directory without)
#
# Commands:
#   prepare <downloads> <release> <bytes> <reserve-bytes>
#       mkdir <downloads> (only when its parent exists; no -p chain) and
#       mark it as ours (.openpairing-downloads, hidden: Caddy's `hide .*`
#       keeps it unserved); remove stale uploads (.new-*) of an aborted
#       deploy; refuse (exit 3) when the file system has less than
#       <bytes> + <reserve-bytes> free; create .new-<release>/.
#   commit <downloads> <release> <manifest-sha256> <sums-sha256>
#       refuse a <downloads> without the marker; check the upload: only
#       regular files, manifest.json and SHA256SUMS against the hashes the
#       deploy took locally, every other file against SHA256SUMS — a file it
#       does not list is refused too (exit 4 on any mismatch, the served
#       release unchanged), make it world-readable,
#       rename it to <release>, switch `current` atomically (rename of a new
#       symlink over the old one), then remove the entries it recognises as
#       its own: old releases (directories holding manifest.json and
#       SHA256SUMS), .new-* leftovers, .current.tmp. Anything else is left
#       and reported on stderr ("left untouched: <name>"). Only the current
#       release is kept.
#   discard <downloads> <release>
#       remove .new-<release>/ (an upload that failed).
#   status <downloads>
#       print the release `current` points at (empty when none).
#
# Safety (the server runs this as root; a wrong path must not cost the
# deployment): every command refuses a <downloads> that is not absolute,
# whose last path component is not exactly `downloads`, that is `/` or a
# symlink, and — commit / discard / status — one that does not exist.
# Every delete goes through remove_tree, which refuses anything not directly
# inside <downloads> and never touches `current` or the marker; `find
# -delete` never follows a symlink (it removes the link, not its target).
#
# First deploy: step 4 of deploy.sh (`mkdir -p downloads`) creates the
# directory empty, before any prepare; prepare then adds the marker, so the
# first commit finds it. A directory that never saw a prepare is refused by
# commit.
# ──────────────────────────────────────────────────────────
set -euo pipefail

MARKER=".openpairing-downloads"

die() { echo "downloads: $*" >&2; exit "${2:-1}"; }

# A release name is a version plus a UTC stamp; nothing that could walk out
# of <downloads> or hide itself.
valid_release() { [[ "$1" =~ ^[0-9A-Za-z][0-9A-Za-z.+_-]{0,127}$ ]]; }

cmd="${1:-}"
dir="${2:-}"
[[ -n "$cmd" && -n "$dir" ]] || die "usage: $0 prepare|commit|discard|status <downloads> …" 2
[[ "$dir" == /* ]] || die "<downloads> must be an absolute path: $dir" 2
[[ "$dir" != / ]] || die "refusing / as <downloads>" 2
[[ "${dir##*/}" == downloads ]] || die "refusing $dir: <downloads> must be a directory named exactly 'downloads'" 2
[[ ! -L "$dir" ]] || die "refusing $dir: <downloads> is a symlink" 2
if [[ -e "$dir" && ! -d "$dir" ]]; then die "refusing $dir: not a directory" 2; fi
if [[ "$cmd" != prepare && ! -d "$dir" ]]; then die "refusing $dir: no such directory" 2; fi

# remove_tree <path>…: delete each tree (depth first; a missing one is fine).
# Only entries directly inside <downloads>, never `current` or the marker.
remove_tree() {
  local p name
  for p in "$@"; do
    name="${p#"$dir"/}"
    if [[ "$p" != "$dir/$name" || -z "$name" || "$name" == */* || "$name" == . || "$name" == .. \
          || "$name" == current || "$name" == "$MARKER" ]]; then
      die "refusing to delete $p: not an entry of $dir it may remove" 1
    fi
    [[ -e "$p" || -L "$p" ]] || continue
    find "$p" -depth -delete
  done
}

# is_old_release <path>: a directory (not a link) holding a manifest.json
# and a SHA256SUMS (regular files, not links) — what commit itself made.
is_old_release() {
  [[ -d "$1" && ! -L "$1" && -f "$1/manifest.json" && ! -L "$1/manifest.json" \
     && -f "$1/SHA256SUMS" && ! -L "$1/SHA256SUMS" ]]
}

case "$cmd" in
  prepare)
    release="${3:-}"; bytes="${4:-}"; reserve="${5:-}"
    valid_release "$release" || die "bad release name: $release" 2
    [[ "$bytes" =~ ^[0-9]+$ && "$reserve" =~ ^[0-9]+$ ]] || die "bytes and reserve must be numbers" 2
    if [[ ! -d "$dir" ]]; then
      parent="${dir%/*}"
      [[ -d "${parent:-/}" ]] || die "refusing $dir: its parent ${parent:-/} does not exist" 2
      mkdir -- "$dir"
    fi
    if [[ -L "$dir/$MARKER" || ( -e "$dir/$MARKER" && ! -f "$dir/$MARKER" ) ]]; then
      die "refusing $dir: $MARKER is not a regular file" 2
    fi
    [[ -f "$dir/$MARKER" ]] || printf 'OpenPairing offline downloads (scripts/offline/downloads-remote.sh). Do not delete.\n' >"$dir/$MARKER"
    # Leftovers of an aborted upload: nobody serves them, they only take space.
    while IFS= read -r -d '' stale; do remove_tree "$stale"; done \
      < <(find "$dir" -mindepth 1 -maxdepth 1 -name '.new-*' -print0)
    avail_kb=$(df --output=avail -k "$dir" | tail -n1 | tr -d ' ')
    need_kb=$(( (bytes + reserve + 1023) / 1024 ))
    if (( avail_kb < need_kb )); then
      die "not enough free disk for the upload: $(( avail_kb / 1024 )) MB free, $(( need_kb / 1024 )) MB needed ($(( bytes / 1024 / 1024 )) MB release + $(( reserve / 1024 / 1024 )) MB reserve). Nothing uploaded; the current release stays served. Free disk (./scripts/deploy.sh --cleanup) and re-run, or deploy with --skip-offline-binaries." 3
    fi
    mkdir -- "$dir/.new-$release"
    echo "$dir/.new-$release"
    ;;

  commit)
    release="${3:-}"; manifest_sha="${4:-}"; sums_sha="${5:-}"
    valid_release "$release" || die "bad release name: $release" 2
    [[ "$manifest_sha" =~ ^[0-9a-f]{64}$ && "$sums_sha" =~ ^[0-9a-f]{64}$ ]] || die "commit needs the SHA-256 of manifest.json and SHA256SUMS" 2
    [[ -f "$dir/$MARKER" && ! -L "$dir/$MARKER" ]] \
      || die "refusing $dir: no $MARKER marker (not a downloads directory prepared by this script)" 2
    upload="$dir/.new-$release"
    [[ -d "$upload" && ! -L "$upload" ]] || die "no upload at $upload" 1
    [[ -z "$(find "$upload" -mindepth 1 ! -type f -print -quit)" ]] \
      || die "upload holds something other than regular files — not switched; the current release stays served" 4
    [[ -f "$upload/SHA256SUMS" && -f "$upload/manifest.json" ]] || die "upload incomplete: SHA256SUMS / manifest.json missing" 4
    if ! ( cd "$upload" && printf '%s  manifest.json\n%s  SHA256SUMS\n' "$manifest_sha" "$sums_sha" | sha256sum --check --quiet --strict - \
           && sha256sum --check --quiet --strict SHA256SUMS ); then
      die "upload does not match its SHA256SUMS — not switched; the current release stays served" 4
    fi
    # Nothing is served unchecked: each file is manifest.json, SHA256SUMS or listed there.
    listed="$(sed -n 's/^[0-9a-f]\{64\}  //p' "$upload/SHA256SUMS")"
    while IFS= read -r -d '' f; do
      name="${f##*/}"
      [[ "$name" == manifest.json || "$name" == SHA256SUMS ]] && continue
      grep -Fxq -- "$name" <<<"$listed" \
        || die "upload holds $name, which SHA256SUMS does not list — not switched; the current release stays served" 4
    done < <(find "$upload" -mindepth 1 -maxdepth 1 -type f -print0)
    chmod 0755 "$upload"
    chmod 0644 "$upload"/*
    [[ ! -e "$dir/$release" && ! -L "$dir/$release" ]] || die "release $release exists already" 1
    mv -T -- "$upload" "$dir/$release"
    # The switch: one rename of a fresh symlink over `current`.
    remove_tree "$dir/.current.tmp"
    ln -s -- "$release" "$dir/.current.tmp"
    mv -T -- "$dir/.current.tmp" "$dir/current"
    # Only the current release is kept (prod's disk is small) — of what this
    # script made; anything else is reported and left.
    while IFS= read -r -d '' entry; do
      name="${entry##*/}"
      case "$name" in
        current|"$MARKER"|"$release") continue ;;
        .new-*|.current.tmp) remove_tree "$entry" ;;
        *)
          if is_old_release "$entry"; then
            remove_tree "$entry"
          else
            echo "downloads: left untouched: $name" >&2
          fi
          ;;
      esac
    done < <(find "$dir" -mindepth 1 -maxdepth 1 -print0)
    echo "current -> $release"
    ;;

  discard)
    release="${3:-}"
    valid_release "$release" || die "bad release name: $release" 2
    remove_tree "$dir/.new-$release"
    ;;

  status)
    if [[ -L "$dir/current" ]]; then readlink "$dir/current"; fi
    ;;

  *) die "unknown command: $cmd" 2 ;;
esac
