#!/usr/bin/env bash
# ─── The older Linux binaries of e2e/tests/binary/update.spec.ts ─────────────
# e2e/binary/build-old-binaries.sh <output dir>
# (docs/plans/offline-single-binary.md, Phase 5 D)
#
# Builds this branch's Phase 2 head (bf5a9168) and Phase 3a head (7f10cf8a)
# for linux-x64 from `git archive` snapshots under node_modules/.cache/p5-old/
# (inside the checkout: Turbopack resolves `next` only below its root), with
# this checkout's node_modules hard-linked (the two heads differ only by
# dev-tooling packages the build does not use) and the offline build cache
# (JRE, Node, bbpPairings downloads) hard-linked too. Then:
#   E2E_BINARY_OLD_DIR=<output dir> ./e2e/run.sh --driver binary
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
OUT="${1:?usage: $0 <output dir>}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
WORK="$PROJECT_DIR/node_modules/.cache/p5-old"
mkdir -p "$OUT" "$WORK"
declare -A NAMES=([bf5a9168]=phase2 [7f10cf8a]=phase3a)
for commit in bf5a9168 7f10cf8a; do
  dir="$WORK/$commit"
  if [[ ! -d "$dir/src" ]]; then
    mkdir -p "$dir"
    git -C "$PROJECT_DIR" archive "$commit" | tar -x -C "$dir"
    mkdir -p "$dir/node_modules/.cache/openpairing-offline-build"
    for e in "$PROJECT_DIR"/node_modules/* "$PROJECT_DIR"/node_modules/.bin "$PROJECT_DIR"/node_modules/.package-lock.json; do
      [[ -e "$e" ]] && cp -al "$e" "$dir/node_modules/"
    done
    for e in downloads jre bbp toolchain javafo-daemon; do
      src="$PROJECT_DIR/node_modules/.cache/openpairing-offline-build/$e"
      [[ -e "$src" ]] && cp -al "$src" "$dir/node_modules/.cache/openpairing-offline-build/"
    done
    # The version string reads git: a repository of its own, one commit.
    (cd "$dir" && git init -q && git add -A >/dev/null && git -c user.email=e2e@local -c user.name=e2e commit -qm "snapshot of $commit")
  fi
  (cd "$dir" && npx prisma generate >"$WORK/$commit-gen.log" 2>&1 && node scripts/build-offline.mjs --targets linux-x64 >"$WORK/$commit-build.log" 2>&1) \
    || { tail -20 "$WORK/$commit-build.log"; exit 1; }
  cp "$dir"/dist-offline/openpairing-*-linux-x64 "$OUT/openpairing-${NAMES[$commit]}-$commit-linux-x64"
  echo "built $OUT/openpairing-${NAMES[$commit]}-$commit-linux-x64"
done
