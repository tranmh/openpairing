#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────
# Publishes a filtered snapshot of this (private) repository to the public one:
# one commit per release, holding the tree of <source> minus .publicignore.
# The private history is never part of it.
#
#   scripts/publish-public.sh                 dry run: build, check, print the push command
#   scripts/publish-public.sh --push          build, check, push (never with --force)
#   scripts/publish-public.sh --initial       a commit without a parent (cuts off the public
#                                             history); never pushed, prints the force push
#
# Options:
#   --dry-run          no push (default)
#   --push             push the snapshot to <remote>/<branch>
#   --source <ref>     commit to publish (default: master)
#   --remote <name>    git remote of the public repository (default: public)
#   --branch <name>    public branch (default: main)
#   --initial          no parent, even if the public branch exists
#   --message <text>   subject line (default: OpenPairing <version> — snapshot <date>)
#   -h, --help         this text
#
# Environment: PUBLIC_AUTHOR_NAME, PUBLIC_AUTHOR_EMAIL — author and committer
# of the public commit (default: Minh Cuong Tran, GitHub noreply address).
#
# Works only from the committed <source>: .publicignore, the guard patterns
# (scripts/publish-public.guard) and every file are read from that commit. The
# working tree and the index are neither read nor changed, so a dirty tree does
# not matter — and uncommitted changes are not published.
#
# The leak guard stops the run when the snapshot still holds an excluded path,
# a tournament / office / media file under docs/, a key, .env or jar file, or
# text matching a guard pattern. Not covered: text inside binary files and
# archives (git grep -I skips them).
#
# Written to the local repository, never pushed: refs/public/<branch>-candidate
# (keeps the commit from being garbage-collected) and a line "<public sha>
# <source sha> <date>" in <git dir>/public-snapshots.log.
#
# One-time setup: git remote add public git@github.com:tranmh/openpairing.git
#
# Exit codes: 0 done or nothing to publish, 1 error, 2 usage, 3 leak guard,
# 4 push refused (needs a force push by hand).
# ──────────────────────────────────────────────────────────
set -euo pipefail

IGNORE_FILE=".publicignore"
GUARD_FILE="scripts/publish-public.guard"
MAX_HITS=40

AUTHOR_NAME="${PUBLIC_AUTHOR_NAME:-Minh Cuong Tran}"
AUTHOR_EMAIL="${PUBLIC_AUTHOR_EMAIL:-tranmh@users.noreply.github.com}"

die() { echo "publish-public.sh: $*" >&2; exit 1; }
warn() { echo "publish-public.sh: warning: $*" >&2; }
usage_error() { echo "publish-public.sh: $* (see --help)" >&2; exit 2; }
show_help() { awk 'NR > 2 && /^# ─/ { exit } NR > 2 { sub(/^# ?/, ""); print }' "${BASH_SOURCE[0]}"; }

push=0 initial=0
source_ref=master remote=public branch=main message=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) push=0 ;;
    --push) push=1 ;;
    --initial) initial=1 ;;
    --source | --remote | --branch | --message)
      { [ $# -ge 2 ] && [ -n "$2" ]; } || usage_error "$1 needs a value"
      case "$1" in
        --source) source_ref="$2" ;;
        --remote) remote="$2" ;;
        --branch) branch="$2" ;;
        --message) message="$2" ;;
      esac
      shift
      ;;
    -h | --help) show_help; exit 0 ;;
    *) usage_error "unknown option: $1" ;;
  esac
  shift
done

# ── Preconditions ───────────────────────────────────────────────────────
top="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git work tree"
cd "$top"
source_sha="$(git rev-parse --verify --quiet --end-of-options "$source_ref^{commit}")" \
  || die "--source $source_ref does not name a commit"
git check-ref-format "refs/remotes/$remote/$branch" \
  || usage_error "invalid --remote or --branch: $remote/$branch"
tracking_ref="refs/remotes/$remote/$branch"

has_remote=0
if git remote get-url "$remote" >/dev/null 2>&1; then has_remote=1; fi
if [ "$push" = 1 ] && [ "$has_remote" = 0 ]; then
  die "no git remote named $remote (git remote add $remote <url>)"
fi

ignore_text="$(git show "$source_sha:$IGNORE_FILE" 2>/dev/null)" \
  || die "$IGNORE_FILE is not in the source commit ($source_ref)"
guard_text="$(git show "$source_sha:$GUARD_FILE" 2>/dev/null)" \
  || die "$GUARD_FILE is not in the source commit ($source_ref)"

# Drops comments, blank lines, trailing blanks and CR.
config_lines() { sed -e 's/[[:space:]]*$//' -e '/^[[:space:]]*#/d' -e '/^$/d' <<<"$1"; }

mapfile -t excludes < <(config_lines "$ignore_text")
mapfile -t guard_lines < <(config_lines "$guard_text")
[ "${#excludes[@]}" -gt 0 ] || die "$IGNORE_FILE lists no path"
[ "${#guard_lines[@]}" -gt 0 ] || die "$GUARD_FILE lists no pattern"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# ── Tree: <source> minus the excluded paths, in a temporary index ───────
index() { GIT_INDEX_FILE="$tmp/index" git "$@"; }

index read-tree "$source_sha"
source_files="$(git ls-tree -r --name-only "$source_sha" | wc -l)"
for entry in "${excludes[@]}"; do
  case "/$entry/" in
    // | //* | */./* | */../*) die "$IGNORE_FILE: not a repo-relative path: $entry" ;;
  esac
  index --literal-pathspecs ls-files -z -- "${entry%/}" >"$tmp/excluded"
  if [ ! -s "$tmp/excluded" ]; then
    warn "$IGNORE_FILE: nothing matches $entry"
    continue
  fi
  # Not `git rm --cached`: that compares with HEAD and the working tree.
  index update-index -z --force-remove --stdin <"$tmp/excluded"
done
tree="$(index write-tree)"

# ── Leak guard ──────────────────────────────────────────────────────────
leaks=0
# report <what> <file with one hit per line>
report() {
  local count shown=0 line
  count="$(wc -l <"$2")"
  [ "$count" -gt 0 ] || return 0
  leaks=$((leaks + count))
  echo "LEAK: $1 — $count hit(s)" >&2
  while IFS= read -r line && [ "$shown" -lt "$MAX_HITS" ]; do
    echo "  ${line:0:240}" >&2
    shown=$((shown + 1))
  done <"$2"
  [ "$count" -le "$MAX_HITS" ] || echo "  … and $((count - MAX_HITS)) more" >&2
}

git ls-tree -r -z --name-only "$tree" >"$tmp/paths"
: >"$tmp/still-excluded"
: >"$tmp/docs-files"
: >"$tmp/secret-files"
while IFS= read -r -d '' file; do
  for entry in "${excludes[@]}"; do
    if [[ "$file" == "${entry%/}" || "$file" == "${entry%/}"/* ]]; then
      printf '%q\n' "$file" >>"$tmp/still-excluded"
    fi
  done
  lower="${file,,}"
  case "$lower" in
    docs/*.swt | docs/*.swk | docs/*.bak | docs/*.r0[0-9] | docs/*.xlsx | docs/*.xls | \
      docs/*.docx | docs/*.mp3 | docs/*.chm | docs/*.pdf)
      printf '%q\n' "$file" >>"$tmp/docs-files" ;;
  esac
  case "${lower##*/}" in
    .env.example) ;;
    *.pem | *.key | *.p12 | *.pfx | *.jar | .env | .env.* | admin.yml)
      printf '%q\n' "$file" >>"$tmp/secret-files" ;;
  esac
done <"$tmp/paths"
report "excluded path still in the snapshot" "$tmp/still-excluded"
report "tournament, office or media file under docs/" "$tmp/docs-files"
report "key, environment or jar file" "$tmp/secret-files"

for line in "${guard_lines[@]}"; do
  IFS=$'\t' read -r -a fields <<<"$line"
  pathspecs=("." ":(exclude,literal)$GUARD_FILE")
  for field in "${fields[@]:1}"; do
    case "$field" in
      "") ;;
      allow:?*) pathspecs+=(":(exclude,glob)${field#allow:}") ;;
      *) die "$GUARD_FILE: unknown suffix \"$field\"" ;;
    esac
  done
  # git grep: 0 = hits, 1 = none, anything else = the check did not run.
  rc=0
  git -c core.quotePath=false grep -I -n --no-color -E -e "${fields[0]}" "$tree" -- "${pathspecs[@]}" \
    >"$tmp/hits" || rc=$?
  [ "$rc" -le 1 ] || die "$GUARD_FILE: git grep failed on pattern ${fields[0]}"
  sed "s/^$tree://" "$tmp/hits" >"$tmp/hits-short"
  report "pattern ${fields[0]}" "$tmp/hits-short"
done

if [ "$leaks" -gt 0 ]; then
  echo "publish-public.sh: $leaks leak(s) in the snapshot of $source_ref — no commit created" >&2
  exit 3
fi

# ── Parent: the public branch as it is now ──────────────────────────────
if [ "$has_remote" = 1 ]; then
  rc=0
  git ls-remote --exit-code "$remote" "refs/heads/$branch" >/dev/null || rc=$?
  case "$rc" in
    0) git fetch --quiet --no-tags "$remote" "+refs/heads/$branch:$tracking_ref" ;;
    2) # The remote answers, but has no such branch: a stale tracking ref is no parent.
      if git show-ref --verify --quiet "$tracking_ref"; then git update-ref -d "$tracking_ref"; fi ;;
    *) die "cannot read the remote $remote" ;;
  esac
fi

parent=""
if [ "$initial" = 0 ]; then
  parent="$(git rev-parse --verify --quiet "$tracking_ref^{commit}")" || parent=""
fi
log_file="$(git rev-parse --git-common-dir)/public-snapshots.log"
if [ -n "$parent" ]; then
  if [ "$(git rev-parse "$parent^{tree}")" = "$tree" ]; then
    echo "nothing to publish: $remote/$branch already has this tree ($tree)"
    exit 0
  fi
  if ! grep -qs "^$parent " "$log_file"; then
    warn "$remote/$branch ($parent) is not a snapshot made from this clone — its history stays public; --initial cuts it off"
  fi
fi

# ── Commit ──────────────────────────────────────────────────────────────
today="$(date +%F)"
if [ -z "$message" ]; then
  package_json="$(git show "$source_sha:package.json" 2>/dev/null)" || package_json=""
  version="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' <<<"$package_json" | sed -n 1p)"
  [ -n "$version" ] || die "no version in package.json of the source commit (use --message)"
  message="OpenPairing $version — snapshot $today"
fi
now="$(date +%s) +0000"
parent_args=()
if [ -n "$parent" ]; then parent_args=(-p "$parent"); fi
commit="$(printf '%s\n\nFiltered snapshot of the development repository.\n' "$message" \
  | GIT_AUTHOR_NAME="$AUTHOR_NAME" GIT_AUTHOR_EMAIL="$AUTHOR_EMAIL" GIT_AUTHOR_DATE="$now" \
    GIT_COMMITTER_NAME="$AUTHOR_NAME" GIT_COMMITTER_EMAIL="$AUTHOR_EMAIL" GIT_COMMITTER_DATE="$now" \
    git commit-tree "$tree" "${parent_args[@]}")"
git update-ref "refs/public/$branch-candidate" "$commit"
echo "$commit $source_sha $today" >>"$log_file"

# ── Summary ─────────────────────────────────────────────────────────────
public_files="$(git ls-tree -r --name-only "$tree" | wc -l)"
total_size="$(git ls-tree -r --format='%(objectsize)' "$tree" | awk '{ s += $1 } END { printf "%.1f MB", s / 1000000 }')"
echo "tree:      $tree"
echo "commit:    $commit"
echo "parent:    ${parent:-none — initial}"
echo "files:     $public_files ($total_size)"
echo "excluded:  $((source_files - public_files)) files"

# ── Push, or the command for it ─────────────────────────────────────────
refspec="$commit:refs/heads/$branch"
if [ "$initial" = 1 ]; then
  echo
  echo "A snapshot without a parent replaces the public history; this script never does that."
  [ "$has_remote" = 1 ] || echo "First: git remote add $remote <url of the public repository>"
  echo "Run by hand: git push --force $remote $refspec"
  if [ "$push" = 1 ]; then
    echo "publish-public.sh: --initial is never pushed" >&2
    exit 4
  fi
elif [ "$push" = 1 ]; then
  git push "$remote" "$refspec"
  echo "pushed to $remote/$branch"
else
  echo
  echo "Dry run, nothing pushed."
  if [ "$has_remote" = 0 ]; then
    echo "No git remote named $remote, so the public branch was not read. Next:"
    echo "  git remote add $remote <url of the public repository>, then run this script again"
  else
    echo "Next: git push $remote $refspec"
  fi
fi
