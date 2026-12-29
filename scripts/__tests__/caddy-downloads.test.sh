#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Proof of the /downloads/* serving (docs/plans/offline-single-binary.md,
# Phase 2b): the production Caddyfile validates, and its offline_downloads
# block — copied verbatim between the BEGIN / END markers — served by a
# local caddy:2-alpine container on a scratch port from a scratch downloads
# directory laid out as scripts/offline/downloads-remote.sh lays it out:
# headers, range requests, 404s, no directory listing, and a release switch
# while Caddy runs (the bind mount + `current` symlink).
#
#   bash scripts/__tests__/caddy-downloads.test.sh
#
# Needs docker and the caddy:2-alpine image (pulled once). No other network:
# the container listens on 127.0.0.1 only.
# ──────────────────────────────────────────────────────────
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
CADDYFILE="$ROOT/Caddyfile"
REMOTE="$ROOT/scripts/offline/downloads-remote.sh"
IMAGE="caddy:2-alpine"
PORT="${CADDY_TEST_PORT:-58471}"
NAME="caddy-downloads-test-$$"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/caddy-downloads-test.XXXXXX")"
BASE="http://127.0.0.1:$PORT"

PASS=0
FAIL=0
ok()   { PASS=$((PASS + 1)); echo "  ok   $1"; }
bad()  { FAIL=$((FAIL + 1)); echo "  FAIL $1"; }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  # The container wrote nothing (read-only mount); our scratch files only.
  find "$WORK" -depth -delete 2>/dev/null || true
}
trap cleanup EXIT

command -v docker >/dev/null || { echo "docker is required"; exit 2; }

echo "1. caddy validate (the whole production Caddyfile, no network)"
if docker run --rm --network none -v "$CADDYFILE:/etc/caddy/Caddyfile:ro" "$IMAGE" \
     caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >"$WORK/validate.log" 2>&1; then
  ok "Caddyfile is valid"
else
  bad "Caddyfile is valid"; tail -20 "$WORK/validate.log"
fi

echo "2. the offline_downloads block on a scratch port"
block="$(sed -n '/^# BEGIN offline_downloads/,/^# END offline_downloads/p' "$CADDYFILE")"
[[ -n "$block" ]] || { bad "markers found in the Caddyfile"; exit 1; }
cat >"$WORK/Caddyfile" <<EOF
{
	admin off
	auto_https off
}
$block

:8080 {
	import offline_downloads
	handle {
		respond "app" 200
	}
}
EOF

# A release as deploy.sh ships it (small stand-in binaries).
DL="$WORK/downloads"
mkdir -p "$DL"
make_release() {  # make_release <version> → uploads, commits (switches current)
  local version="$1" release="$1-20261217T000000Z" up
  up="$(bash "$REMOTE" prepare "$DL" "$release" 1 0)" || return 1
  head -c 300000 /dev/urandom >"$up/openpairing-$version-linux-x64"
  head -c 200000 /dev/urandom >"$up/openpairing-$version-win-x64.exe"
  (cd "$up" && sha256sum "openpairing-$version-win-x64.exe" "openpairing-$version-linux-x64" >SHA256SUMS)
  printf '{"schema":1,"version":"%s"}\n' "$version" >"$up/manifest.json"
  bash "$REMOTE" commit "$DL" "$release" \
    "$(sha256sum "$up/manifest.json" | cut -d' ' -f1)" "$(sha256sum "$up/SHA256SUMS" | cut -d' ' -f1)" >/dev/null
}
make_release 0.1.0-aaaaaaa || { bad "release laid out"; exit 1; }
mkdir -p "$DL/.new-stale-upload"
echo secret >"$DL/current/.hidden"
chmod -R a+rX "$DL"

docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8080" \
  -v "$WORK/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$DL:/srv/downloads:ro" "$IMAGE" >/dev/null \
  || { bad "caddy container started"; exit 1; }
for _ in $(seq 1 50); do curl -s -o /dev/null "$BASE/" && break; sleep 0.2; done

hdr() { curl -s -o /dev/null -D - "$@" | tr -d '\r'; }
has() { grep -qi "^$1" <<<"$2"; }

BIN="openpairing-0.1.0-aaaaaaa-linux-x64"
EXE="openpairing-0.1.0-aaaaaaa-win-x64.exe"

# What Caddy's `root * /srv/downloads/current` resolves: a relative symlink
# inside the read-only bind mount, not a plain directory.
check "current is a relative symlink (not a directory)" '[[ -L "$DL/current" && "$(readlink "$DL/current")" != /* ]]'
check "the marker is not served"                      'has "HTTP/1.1 404" "$(hdr "$BASE/downloads/.openpairing-downloads")"'
h="$(hdr "$BASE/downloads/$EXE")"
check "binary: 200"                                   'has "HTTP/1.1 200" "$h"'
check "binary: Content-Type application/octet-stream" 'has "Content-Type: application/octet-stream" "$h"'
check "binary: Content-Disposition attachment"        'has "Content-Disposition: attachment" "$h"'
check "binary: nosniff"                               'has "X-Content-Type-Options: nosniff" "$h"'
check "binary: cached a year, immutable"              'has "Cache-Control: public, max-age=31536000, immutable" "$h"'
check "binary: Accept-Ranges bytes"                   'has "Accept-Ranges: bytes" "$h"'
check "binary: Content-Length 200000"                 'has "Content-Length: 200000" "$h"'
check "binary: ETag (resume validation)"              'has "Etag:" "$h"'

h="$(hdr -r 100000-100099 "$BASE/downloads/$BIN")"
check "range: 206 Partial Content"                    'has "HTTP/1.1 206" "$h"'
check "range: Content-Range bytes 100000-100099/300000" 'has "Content-Range: bytes 100000-100099/300000" "$h"'
curl -s -r 100000-100099 "$BASE/downloads/$BIN" >"$WORK/part"
check "range: exactly the requested bytes"            'cmp -s "$WORK/part" <(tail -c +100001 "$DL/current/$BIN" | head -c 100)'
# A resume: the first half, then "the rest from byte N".
curl -s -r 0-149999 "$BASE/downloads/$BIN" >"$WORK/resumed"
curl -s -r 150000- "$BASE/downloads/$BIN" >>"$WORK/resumed"
check "resume: two ranges reassemble the file"        'cmp -s "$WORK/resumed" "$DL/current/$BIN"'
h="$(hdr -r 999999- "$BASE/downloads/$BIN")"
check "range past the end: 416"                       'has "HTTP/1.1 416" "$h"'

h="$(hdr "$BASE/downloads/manifest.json")"
check "manifest: 200 application/json"                'has "HTTP/1.1 200" "$h" && has "Content-Type: application/json" "$h"'
check "manifest: no-cache"                            'has "Cache-Control: no-cache" "$h"'
check "manifest: not an attachment"                   '! has "Content-Disposition" "$h"'
h="$(hdr "$BASE/downloads/SHA256SUMS")"
check "SHA256SUMS: text/plain, no-cache"              'has "Content-Type: text/plain; charset=utf-8" "$h" && has "Cache-Control: no-cache" "$h"'
curl -s "$BASE/downloads/SHA256SUMS" >"$WORK/sums"
check "SHA256SUMS: verifies the served files"         '(cd "$DL/current" && sha256sum --check --quiet --strict "$WORK/sums")'

h="$(hdr "$BASE/downloads/nope.exe")"
check "missing file: 404"                             'has "HTTP/1.1 404" "$h"'
check "missing file: not cached a year"               '! has "Cache-Control: public" "$h"'
check "no directory listing: /downloads/ is 404"      'has "HTTP/1.1 404" "$(hdr "$BASE/downloads/")"'
check "dot files hidden: /downloads/.hidden is 404"   'has "HTTP/1.1 404" "$(hdr "$BASE/downloads/.hidden")"'
check "uploads not served: /downloads/.new-stale-upload/ 404" 'has "HTTP/1.1 404" "$(hdr "$BASE/downloads/.new-stale-upload/")"'
check "no way out of current/: /downloads/../Caddyfile" '[[ "$(curl -s --path-as-is "$BASE/downloads/../current/manifest.json")" != *schema* ]]'
check "other paths go to the app: /download"          '[[ "$(curl -s "$BASE/download")" == app ]]'
check "other paths go to the app: /downloadsx"        '[[ "$(curl -s "$BASE/downloadsx")" == app ]]'

echo "3. a new release switched in while Caddy runs"
make_release 0.2.0-bbbbbbb || bad "second release committed"
check "the new manifest is served at once"            '[[ "$(curl -s "$BASE/downloads/manifest.json")" == *0.2.0-bbbbbbb* ]]'
check "the new binary is served"                      'has "HTTP/1.1 200" "$(hdr "$BASE/downloads/openpairing-0.2.0-bbbbbbb-win-x64.exe")"'
check "the old binary is gone (404)"                  'has "HTTP/1.1 404" "$(hdr "$BASE/downloads/$EXE")"'
check "only the current release (+ the marker) on disk" '[[ "$(find "$DL" -mindepth 1 -maxdepth 1 | LC_ALL=C sort | xargs -n1 basename | tr "\n" " ")" == ".openpairing-downloads 0.2.0-bbbbbbb-20261217T000000Z current " ]]'
check "current is still a relative symlink"           '[[ -L "$DL/current" && "$(readlink "$DL/current")" == 0.2.0-bbbbbbb-20261217T000000Z ]]'

echo ""
echo "caddy-downloads: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
