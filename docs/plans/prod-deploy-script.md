# Plan: `scripts/deploy.sh` — interactive defensive deploy to `openpairing01`

## Context

Production runs a self-hosted Docker Compose stack on `root@openpairing01:~/work/swiss-manager/`. The remote has **no GitHub access**, so code transfer goes via tarball + scp. Today's deploy is a 119-commit, 8-migration jump from `a0003e0c` to `master`, with real production data behind it. The user wants a single interactive `deploy.sh` that drives the seven steps from this conversation, prompts before every transition (`--yes` to bypass), runs health checks at internal *and* external scope, and exposes a tested rollback path that defaults to code-only and asks before touching the DB.

This plan describes the script. It does not modify any application code.

## Script location and shape

- **Path**: `scripts/deploy.sh` (alongside `db-backup.sh`, `oom-watcher.sh` — same `bash` style/conventions).
- **Invocation**:
  - `./scripts/deploy.sh` — interactive deploy.
  - `./scripts/deploy.sh --yes` — skip per-step prompts (kept for re-runs once trusted; destructive prompts like DB-restore *still* require explicit confirmation regardless of `--yes`).
  - `./scripts/deploy.sh --rollback` — entry point for manual rollback after a deploy. Reads the saved state from `/tmp/openpairing2-deploy.last` and walks the rollback flow without redoing steps 0-6.
- **Strict mode**: `set -euo pipefail`, `IFS=$'\n\t'`, `trap` on `EXIT/ERR/INT` for lockfile cleanup and partial-failure messaging.
- **Configuration constants** (top of file, no env-var indirection — explicit and auditable). `LOCAL_REPO` is the one exception: it is derived from git (the primary checkout of the repo the script lives in, via `git rev-parse --git-common-dir`) so the script works wherever the repo is cloned, and still rejects runs from a worktree:
  ```bash
  LOCAL_REPO="<derived: primary checkout of this repo>"
  REMOTE_HOST="root@openpairing01"
  REMOTE_PATH="/root/work/swiss-manager"
  EXTERNAL_HEALTH_URL="https://openpairing.org/api/health"
  COMPOSE_PROFILE="prod"
  APP_SERVICE="app"
  DB_BACKUP_SERVICE="db-backup"
  IMAGE_NAME="swiss-manager-app"
  HEALTH_TIMEOUT_SECONDS=180
  LOCK_FILE_LOCAL="/tmp/openpairing2-deploy.lock"
  STATE_FILE="/tmp/openpairing2-deploy.last"
  ```

## Deploying from a fresh checkout (another PC)

Everything the deploy needs locally is checked by one script, which also sets it up:

```bash
git clone <origin> openpairing2 && cd openpairing2
./scripts/bootstrap-deploy.sh --check   # lists what is missing, changes nothing (exit 1 = something)
./scripts/bootstrap-deploy.sh           # installs / builds it, asking first
./scripts/deploy.sh
```

- **System packages** (Debian / Ubuntu): git, curl, tar, gzip, unzip, xz-utils; Node.js ≥ 22 + npm (11 recommended); docker + compose plugin with the daemon reachable (group `docker`); openssh-client; bubblewrap (the Linux binary smoke cuts the network with `bwrap --unshare-net`); for the Windows test VM qemu-system-x86, qemu-utils, ovmf, python3, iproute2 and `/dev/kvm` (group `kvm`). Optional: pigz (faster image compression), a JDK (JaVaFo unit tests). The script prints the exact `sudo apt-get install …` line and runs it only after a yes on a terminal (or `--yes`); without sudo it stops with that line.
- **In the repository**: `npm ci`, `npx prisma generate`, `npm run install-bbp`, `npm run install-javafo`. No `.env` and no `admin.yml` are needed to deploy (the server keeps its `.env`; `admin.yml` is a dev file the tarball and the image leave out). Playwright's Chromium is needed (`npx playwright install chromium`; the binary smoke's LAN pass opens pages; on a bare system also `sudo npx playwright install-deps chromium`) — the bootstrap installs it.
- **Windows test VM** (step 0c): scripts in `scripts/offline/winvm/`, data in `OPENPAIRING_WINVM_DIR` (default `${XDG_DATA_HOME:-~/.local/share}/openpairing-winvm`): the Windows 11 Enterprise Evaluation ISO (~7.7 GiB — its download means accepting Microsoft's evaluation terms: `--accept-windows-eval-licence`, or typed `accept`; or `--iso <path>`), then an unattended base build (~25 min, 24 GiB disk). The evaluation ends 90 days after the build: `--rebuild-vm`. A VM directory built elsewhere on the PC: `--adopt-vm <dir>`. The smoke is off by default (step picker); when it is selected and the VM is not ready, step 0c refuses unless `--skip-windows-smoke`.
- **Only the user can provide**: SSH access to `root@openpairing01` (a `Host` block in `~/.ssh/config` or a resolvable name, key auth — `BatchMode`), push access to `origin`, and the primary checkout on `master` (the deploy refuses worktrees). The bootstrap checks these without connecting.
- Step 0 runs `bootstrap-deploy.sh --check` (scoped by `--skip-offline-binaries` / `--skip-windows-smoke`) before lint/test/build; when something is missing it offers to run the bootstrap (interactive, not under `--yes`) or aborts with the exact command.
- Large local files of the deploy go to disk, not `/tmp` (often a RAM disk): the code tarball and the image archive to `DEPLOY_WORK_DIR` (default `~/.cache/openpairing/deploy`), the offline release to `dist-offline/.release-*` (hard links beside the binaries).

## Choosing the steps (step picker)

Right after the start (lock taken, before step 0) the deploy prints every step with its estimated time and lets the operator toggle the optional ones by number; Enter starts, `all` / `none` toggle everything, `q` quits. Default: everything on except the Windows binary smoke (`windows-smoke`, ~35 min in the test VM) — select it in the picker or with `--with windows-smoke`.

| key | step | always? | rough estimate (warm, 8-core PC) |
|---|---|---|---|
| — | 0: branch, clean tree, `bootstrap-deploy.sh --check`, ssh, fetch, `prisma generate`, `next typegen` | yes | 20 s |
| `audit` | 0: `npm audit fix` | | 15 s |
| `typecheck` | 0: `tsc --noEmit` (the only type gate: `next build` does not type-check) | | 1 min |
| `lint` | 0: eslint | | 1 min |
| `test` | 0: vitest | | 3 min |
| `build` | 0: local `next build` (0a runs it again inside Docker; this one only fails sooner) | | 1 min |
| — | 0a: Docker image build (cold 5–10 min) | yes | 2 min |
| `smoke` | 0b: image on a fresh DB, migrations, `/api/health` | | 1 min |
| `offline` | 0c + 7a: offline binaries built, signed, uploaded (= `--skip-offline-binaries`) | | 3 min |
| `linux-smoke` | 0c: Linux binary smoke (needs `offline`) | | 6 min |
| `windows-smoke` | 0c: Windows binary smoke in the test VM (needs `offline`; **off by default**; deselected: no VM needed, loud warning) | | 35 min |
| — | 1–6: push, prod state, resource check, DB backup, code + image transfer, rollback tag, roll | yes | 4 min |
| — | 7: health checks + manual checklist | yes | 30 s |
| `cleanup` | 8: old rollback tags, build cache (`--cleanup` later) | | 20 s |

- **Estimates**: every deploy measures each task it runs — time spent waiting at a prompt and nested tasks left out — and writes `$DEPLOY_WORK_DIR/step-timings` (`<key> <seconds>`, written after each task, so an aborted deploy keeps what it measured; never by `--dry-run`). The next deploy shows those times (`last`) instead of the rough estimates (`~`), and the end of a deploy logs its total.
- **Never deselectable**: the guards and prerequisites, the image build (it *is* the artifact), the DB backup, transfer, rollback tag, roll and health checks — the deploy and its rollback depend on them.
- **Non-interactive**: with `--yes` or without a terminal the list is printed, not asked; `--skip test,lint` deselects, `--with windows-smoke` selects a step that is off by default (an unknown or mandatory key is refused before the lock). The picker starts from the defaults, `--skip`, `--with` and `--skip-offline-binaries`.
- Deselected steps are logged in a banner and recorded as `SKIPPED_STEPS` in the state file. With `windows-smoke` off (the default) the Windows binary ships unsmoked, with a warning, and the prerequisite check does not ask for the test VM. `--skip-windows-smoke` keeps its old meaning for a selected `windows-smoke`: ship anyway when the VM is not ready.

## Helper functions

- `log()` — timestamped echo to stderr.
- `step N TITLE` — prints a numbered banner (`══ Step N: TITLE ══`).
- `confirm "prompt"` — `read -r` → `[y/N]`. Returns 0 only on `y`/`Y`. With `--yes`, auto-yes *unless* the call passes `--always-prompt` (used by destructive actions like DB restore).
- `abort MSG` — `log` + cleanup + `exit 1`.
- `ssh_remote ARGS...` — wraps `ssh -o ServerAliveInterval=30 -o BatchMode=yes "$REMOTE_HOST" "$@"`. Stderr passes through; non-zero exit aborts.
- `remote_compose ARGS...` — sugar for `ssh_remote "cd $REMOTE_PATH && docker compose --profile $COMPOSE_PROFILE $*"`.
- `wait_for_health()` — polls `docker compose ps -a $APP_SERVICE` for `healthy` (Docker's own healthcheck — `Dockerfile:53-58` already defines the right one against `/api/health`); errors out at `HEALTH_TIMEOUT_SECONDS`.
- `record_state KEY VALUE` — appends to `$STATE_FILE` so `--rollback` can recover all the names captured during the failed deploy (`PREV_REMOTE_SHA`, `BACKUP_FILE`, `ROLLBACK_TAG`, `DEPLOY_SHA`).

## The seven steps (plus a sub-step 2a for prod resource checks)

### Step 0 — preflight (local-only, no side effects)

1. Refuse if `$LOCK_FILE_LOCAL` exists. Show stale-lock-removal hint.
2. `touch $LOCK_FILE_LOCAL` and `trap "rm -f $LOCK_FILE_LOCAL" EXIT`.
3. Verify `pwd` resolves to `$LOCAL_REPO` (else abort — don't deploy from a worktree by accident). Then `scripts/bootstrap-deploy.sh --check` (this PC's prerequisites, see "Deploying from a fresh checkout").
4. `git symbolic-ref --short HEAD` must be `master`.
5. `git status --porcelain` must be empty.
6. `git fetch origin` (read-only).
7. `npm run lint` — failure → confirm "continue anyway? [y/N]".
8. `npm test` — failure → confirm "continue anyway? [y/N]".
9. `rm -rf .next && npm run build` — failure → **abort**, no override. Production build must pass; this is the gate that caught the type-check failures earlier today.
10. Capture `DEPLOY_SHA=$(git rev-parse HEAD)` and `record_state DEPLOY_SHA $DEPLOY_SHA`.
11. Show `git log --oneline origin/master..HEAD`. (The deploy-confirm prompt is no longer here — it moved to the end of step 0b so the operator only confirms once every local gate is green.)

### Step 0a — local Docker build (produces the image that ships in step 6)

> **2026-07-27 revision: prod never builds.** Step 6 originally re-ran `docker compose --profile prod build app` on the prod host. On 2026-07-27 that build (Next.js on the Babel path, and `docker build` runs outside any compose memory limit) consumed all RAM on the 4 GB box, swap-thrashed the host until sshd stopped answering, and took the live site down — recovery required a hard reboot from the provider panel. Since then the image is built **once, locally, here in step 0a**, smoke-tested in step 0b, and shipped to prod as a compressed archive in step 6. This also removes build drift: the bytes that pass the local smoke are the bytes that roll.

1. Refuse if `docker` is not installed (operator must fix host setup before deploying).
2. Refuse if the local docker daemon is down.
3. Run `docker compose --profile $COMPOSE_PROFILE build $APP_SERVICE` locally. The `app` service pins `image: swiss-manager-app:latest` in `docker-compose.yml`, so the tag is identical on both machines regardless of directory naming.
4. Cold build: ~5-10 min. Warm build (buildx layer cache): <1 min.
5. Failure → abort with a hint listing the common causes (missing COPY, npm-ci peer conflict / `.npmrc`, prisma generate, next build).

The successful build leaves `swiss-manager-app:latest` in the local docker daemon — step 0b smoke-tests it and step 6 ships it.

### Step 0b — local container runtime smoke (mirrors prod step 6 `up -d` + step 7 healthcheck)

`docker build` validates the recipe but not the *runtime*. A container that builds fine can still die on prod if `prisma migrate deploy` hits unsafe migration SQL, an env var is missing and the app crashes during startup, or `/api/health` regresses. Adds an end-to-end ephemeral run on local docker.

1. Create disposable docker network `sm-preflight-$$-net`.
2. Start `postgres:16-alpine` (synthetic creds `preflight/preflight/preflight`). Wait up to 30s for `pg_isready`.
3. `docker run -d` the just-built `swiss-manager-app:latest` against that postgres, with **synthetic env only** (`DATABASE_URL`, `AUTH_SECRET`, `NEXTAUTH_URL`, `NODE_ENV=production`). Never reads the canonical clone's `.env` — prod creds (`SMTP_PASS`, real `DATABASE_URL`) must never leak into a local container that could accidentally talk to prod.
4. The container's CMD runs `npx prisma migrate deploy && exec server.js` — same as prod. Migration failures surface as the container exiting early; the loop detects via `docker inspect -f '{{.State.Status}}'` and dumps the last 120 log lines.
5. Poll `/api/health` (via `docker exec node -e fetch(...)`) up to 90s — same probe shape as docker-compose.yml `app.healthcheck`.
6. Teardown is registered on `trap RETURN` so it fires on success, failure, and Ctrl-C.
7. After smoke passes, prompt **"Proceed with deploy of $DEPLOY_SHA?"** — this is the single deploy-confirm gate, replacing the one that used to live at end of step 0. By the time the operator sees it, every local gate (lint, test, next build, docker build, runtime smoke) is green.

Typical warm-cache duration: ~10-15 seconds (postgres 3s, app boot + migrate + health 8-10s).

### Step 1 — push to `origin/master`

- `git log origin/master..HEAD --oneline` displayed once more for the prompt.
- `confirm` → `git push origin master`.
- This is the off-host code backup path (option 2a from the question round). If push fails, abort — prod transfer doesn't happen with code only on the laptop.

### Step 2 — capture pre-deploy state on prod

1. `ssh_remote 'cd $REMOTE_PATH && git rev-parse HEAD'` → `PREV_REMOTE_SHA`.
2. `ssh_remote 'docker image inspect --format={{.Id}} swiss-manager-app:latest'` → `PREV_IMAGE_ID` (may be empty on a never-deployed host; that's fine).
3. `record_state PREV_REMOTE_SHA / PREV_IMAGE_ID`.
4. Display: "Will roll back to commit `$PREV_REMOTE_SHA` if needed."

### Step 2a — prod resource check (placed here so we fail fast, *before* taking a backup or transferring code)

The build is the heaviest event of the deploy: `npm ci` + `next build` + Prisma generate + JaVaFo `javac` all run inside an ephemeral builder container that needs CPU, RAM, and free disk. Disk pressure during a multi-stage build typically manifests as cryptic "no space left on device" half-way through, leaving the previous image still tagged but a layer cache full of garbage. Cheap to check up front.

Resource gathering (one ssh round-trip with a small heredoc to keep parsing in bash, not awk-on-stdout):

```bash
# Returns 6 lines: avail_root_kb, avail_docker_kb, mem_avail_mb, mem_total_mb, load_1m, ncpu
ssh_remote bash -s <<'EOF'
df -P --output=avail / | tail -1
df -P --output=avail /var/lib/docker | tail -1
awk '/MemAvailable/ {print $2/1024}' /proc/meminfo
awk '/MemTotal/    {print $2/1024}' /proc/meminfo
awk '{print $1}' /proc/loadavg
nproc
EOF
```

Thresholds (chosen for this stack — `next build` regularly peaks ~2 GB of node heap; the build context tar is ~150 MB; new image layer ~1 GB; the JDK install is ~500 MB cached but could re-download on a clean apt cache):

| Resource | Soft warn | Hard abort | Rationale |
|---|---|---|---|
| `/` free | < 5 GB | < 2 GB | tarball staging + apt caches + logs |
| `/var/lib/docker` free | < 8 GB | < 3 GB | new image layers + intermediate build cache + the rollback tag |
| MemAvailable | < 1.5 GB | < 800 MB | next build OOMs around 1 GB; leave headroom for the running app + Postgres |
| 1-min load average / nproc | > 2.0 | (warn only) | high steady load makes the build slow but won't fail it |

Behaviour:
- **Hard abort**: print the offending number + the threshold + a hint (`docker system prune -af --volumes` for docker disk; `journalctl --vacuum-time=2d` for /; `docker compose ps` to see what's hot for memory). Exit 1. No prompt — the deploy can't proceed safely.
- **Soft warn**: print the number + threshold + the same hint, and `confirm` (always, even with `--yes`, because the answer depends on the operator's read of the situation: a one-off load spike is fine, a chronic 90 %-full disk is not).
- **Helpful extras** (informational, no gating): show running container memory pressure (`docker stats --no-stream --format ...` for the `app` and `db` containers), and the size of the `db_backups` volume so the operator can see if retention has built up.

Implementation note: the heredoc returns six numbers on stdin in a known order; `read` them into named bash variables and compare with `awk 'BEGIN{exit !(...)}'` for safe floating-point comparison (load average + memory in MB).

Recorded state: `record_state PROD_DISK_FREE_GB`, `PROD_MEM_AVAIL_MB`, `PROD_LOAD_1M` for the post-mortem in case something goes sideways.

### Step 3 — DB backup on prod

1. Show: "About to call `docker compose exec db-backup /usr/local/bin/db-backup.sh`. This appends to the rotation in the `db_backups` volume."
2. `confirm` (always — even with `--yes`).
3. `remote_compose exec -T $DB_BACKUP_SERVICE /usr/local/bin/db-backup.sh` (the existing script: `scripts/db-backup.sh:142-164`).
4. Capture filename: `BACKUP_FILE=$(remote_compose exec -T $DB_BACKUP_SERVICE sh -c 'ls -t /backups/openpairing2_*.sql.gz | head -1')`.
5. Verify: `remote_compose exec -T $DB_BACKUP_SERVICE sh -c "test -s /backups/$(basename $BACKUP_FILE)"`. If empty → **abort, no prompt**. (Per design: a missing backup means no deploy.)
6. `record_state BACKUP_FILE $BACKUP_FILE`.

### Step 4 — code transfer (compress `.git`, scp, extract)

1. `TARBALL=/tmp/openpairing2-deploy-${DEPLOY_SHA:0:12}.tar.gz`.
2. Build the tarball from `$LOCAL_REPO` with these excludes (everything else, including `.git`, ships):
   ```
   --exclude='./node_modules'
   --exclude='./.next'
   --exclude='./out'
   --exclude='./build'
   --exclude='./coverage'
   --exclude='./.claude/worktrees'
   --exclude='./.claude/scheduled_tasks.lock'
   --exclude='./.env*'        # never overwrite prod's .env
   --exclude='./.git.tar.gz'  # leftover from past sessions, in repo root
   --exclude='./test-results'
   --exclude='./playwright-report'
   ```
3. Show `du -h $TARBALL` and `confirm`.
4. `scp $TARBALL $REMOTE_HOST:/tmp/`.
5. **On the remote, before extract**: `ssh_remote 'test -f $REMOTE_PATH/.env && cp $REMOTE_PATH/.env $REMOTE_PATH/.env.deploy-backup'` — defence-in-depth. The `.env*` exclude already protects it, but a copy costs nothing.
6. Extract over the existing tree: `ssh_remote "tar xzf /tmp/$(basename $TARBALL) -C $REMOTE_PATH"`. **No `--delete`** — files only on the remote (e.g. `bin/bbpPairings`, `bin/javafo*.jar` if the remote has prior copies, `node_modules`, `.next`) survive. The Dockerfile rebuilds those in the build stage anyway, so stale ones don't matter.
7. Verify: `ssh_remote 'cd $REMOTE_PATH && git rev-parse HEAD'` should now equal `$DEPLOY_SHA`.
8. Cleanup: `rm $TARBALL` locally and `ssh_remote "rm /tmp/$(basename $TARBALL)"` remotely.

### Step 5 — tag current image for rollback

- If `$PREV_IMAGE_ID` is set:
  - `ROLLBACK_TAG="${IMAGE_NAME}:rollback-$(date +%Y%m%d-%H%M%S)-${PREV_REMOTE_SHA:0:8}"`.
  - `ssh_remote "docker tag $PREV_IMAGE_ID $ROLLBACK_TAG"`.
  - `record_state ROLLBACK_TAG $ROLLBACK_TAG`.
- If empty (first-ever deploy): skip with a printed warning ("no previous image — code-only rollback unavailable, only DB restore + previous-commit checkout").

### Step 6 — ship image and roll (no build on prod)

1. Guard: `swiss-manager-app:latest` must exist locally (step 0a built it) and its architecture must match the prod docker daemon's (`docker version -f '{{.Server.Arch}}'`) — a wrong-arch load would only fail at container start, after the roll began.
2. `docker save swiss-manager-app:latest | gzip` (uses `pigz` when installed) to `/tmp/openpairing2-image-<sha>.tar.gz` (~500 MB compressed), then `scp` to prod.
3. `ssh_remote "docker load -i /tmp/<archive>"` — `docker load` auto-detects gzip, no remote unzip step. Load failure → previous container still running unchanged; abort with the rollback tag preserved. Archive is removed on both sides afterwards (also covered by the EXIT trap locally).
4. Verify the loaded image: compare `docker image inspect -f '{{json .RootFS.Layers}}'` on both sides. Layer digests, not image IDs — a containerd-image-store daemon reports the manifest digest as the ID while legacy overlay2 derives it from the config JSON, so IDs differ for the same bytes (this false-aborted the first save/load deploy on 2026-07-27).
5. `confirm "Roll the app container?"` → `remote_compose up -d --no-build $APP_SERVICE`. **`--no-build` is load-bearing**: the service has a `build:` section, and without the flag a missing/mistagged image would silently trigger the on-prod build this step exists to avoid (the rollback paths use it too). The Dockerfile CMD (`Dockerfile:60`) runs `npx prisma migrate deploy` *before* `node server.js`. Migration failure manifests as a failed container start and is caught in step 7.
6. `wait_for_health` — polls Docker healthcheck (`docker compose ps`) for `healthy` for up to `HEALTH_TIMEOUT_SECONDS`. On timeout → fetch logs, prompt rollback.

Prod's share of this step is scp + gunzip + layer extraction — disk-bound, no compile. The heaviest thing prod ever runs is `docker load`.

> **`.env` changes don't reach sibling services.** Step 6 recreates **only** `$APP_SERVICE`. Docker injects environment at container-*creation* time, so editing `.env` (a new or rotated secret) updates `app` on the next roll but leaves long-lived services like `db-backup` running with their old environment indefinitely. After changing `.env`, recreate every affected service explicitly:
> ```bash
> docker compose --profile prod up -d --force-recreate db-backup
> ```
> This is not hypothetical: a `db-backup` container started before `BACKUP_STATUS_SECRET` was added to `.env` kept skipping its success-heartbeat POST for ~2 weeks (backups still ran and were written to disk — only the heartbeat was missing), which is what triggered the `BACKUP_MISSING` watchdog alert. `scripts/db-backup.sh` now fails loud (non-zero exit + admin email) when the secret is unset so this can't recur silently.

### Step 7 — health checks + smoke prompt

1. **Internal**: `remote_compose exec -T $APP_SERVICE node -e "fetch('http://localhost:3000/api/health').then(r=>{process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"`. Failure → prompt rollback.
2. **External (through Caddy + Cloudflare from this machine)**: `curl --fail --silent --show-error --max-time 10 $EXTERNAL_HEALTH_URL`. Failure → log it but **prompt** (could be DNS/Cloudflare flake unrelated to the rollout).
3. **Smoke prompt**: print a checklist (login, open a tournament, render pairings, generate a round if mid-tournament). Three-way prompt:
   - `[c]ontinue` — mark deploy successful, write `record_state DEPLOY_RESULT success`, release lock.
   - `[r]ollback` — invoke `rollback code-only`, then offer `code-and-db` follow-up via prompt.
   - `[a]bort` — leave the new code running but exit script. Useful for interactive debugging without a rollback.

## Rollback function

`rollback MODE` where `MODE ∈ {code-only, code-and-db}`:

### `code-only` (default)

1. Re-tag the saved rollback image: `ssh_remote "docker tag $ROLLBACK_TAG ${IMAGE_NAME}:latest"`.
2. `ssh_remote "cd $REMOTE_PATH && git checkout $PREV_REMOTE_SHA"` so the source tree on the remote matches the running image (debugging convenience).
3. `remote_compose up -d --no-build $APP_SERVICE` — Compose recreates the container from the (now-old) `:latest`. The Dockerfile CMD will run `prisma migrate deploy` again; this is a no-op against a forward-migrated DB (Prisma sees no new migrations to apply).
4. `wait_for_health`.
5. Internal+external health curl. Failure here is bad — print explicit guidance and exit non-zero.
6. Note in the script output: "Migrations from this deploy are still applied. Old code tolerates the new schema (all migrations were additive). To roll the schema back too, re-run `deploy.sh --rollback` and choose `code-and-db`."

### `code-and-db` (opt-in, separate explicit confirmation)

1. **Always-prompt** confirm with the literal phrase (`read -r ans; [[ "$ans" == "restore" ]]`) — bypassing `--yes`.
2. `remote_compose stop $APP_SERVICE`.
3. Restore the dump (db container has `$POSTGRES_USER`/`$POSTGRES_DB` in its env, so the inner shell resolves them):
   ```
   ssh_remote "cd $REMOTE_PATH && docker compose exec -T db sh -c 'psql -U \$POSTGRES_USER -d \$POSTGRES_DB -c \"DROP SCHEMA public CASCADE; CREATE SCHEMA public;\"'"
   ssh_remote "cd $REMOTE_PATH && docker compose exec -T db-backup gunzip -c /backups/$BACKUP_FILE | docker compose exec -T db sh -c 'psql -U \$POSTGRES_USER -d \$POSTGRES_DB'"
   ```
4. Code rollback as in `code-only`.
5. `remote_compose up -d --no-build $APP_SERVICE`.
6. `wait_for_health` + internal+external health curl.

## Critical files to read/reuse (no edits needed)

- `Dockerfile` (`Dockerfile:60`) — entrypoint runs `prisma migrate deploy` then `node server.js`. The healthcheck (`Dockerfile:53-58`) already targets `/api/health`.
- `docker-compose.yml` (`docker-compose.yml:80-115`) — service names, profile name `prod`, container names (`openpairing2_app`, `openpairing2_db`, `openpairing2_db_backup`).
- `Caddyfile` — confirms external URL `https://openpairing.org`.
- `scripts/db-backup.sh` (`db-backup.sh:142-164`) — manual invocation works the same as the cron call. Filename pattern `openpairing2_<timestamp>.sql.gz` in `/backups/`.
- `.gitignore` — `.env*` is ignored, so the tarball exclude is belt-and-braces (still added).

## Edge cases / safeguards

- **Worktree confusion**: pre-flight `pwd` guard refuses to run from `.claude/worktrees/...`.
- **Stale lockfile after a crash**: hint message tells user how to remove.
- **Concurrent deploy on prod from another laptop**: detected at Step 2 — if `$PREV_REMOTE_SHA` already equals `$DEPLOY_SHA`, abort with "remote already at this commit; nothing to do".
- **First-ever deploy** (no `:latest` image yet): step 5 logs a warning and disables code-only rollback; the DB-restore path still works.
- **Migration failure**: container fails to start → Docker healthcheck never goes `healthy` → `wait_for_health` times out → rollback prompt shows the migration error from `docker compose logs $APP_SERVICE`.
- **Prod resource exhaustion**: prod no longer builds (see step 0a/6 — the 2026-07-27 on-prod build outage), so the worst-case memory event is `docker load` + the container roll. The Step 2a thresholds still gate on RAM/disk up-front; a failed load leaves the previous container running untouched.
- **Caddy/Cloudflare flap during external check**: external failure prompts rather than aborts; user can decide.
- **`.env` overwrite**: triple defence — `.env*` excluded from tarball, no `--delete` in tar extract, defensive `.env.deploy-backup` cp before extraction.
- **`--yes` bypass on destructive ops**: DB restore confirm hard-codes `--always-prompt` so `--yes` never silently wipes prod data.
- **State recovery for `--rollback`**: `/tmp/openpairing2-deploy.last` keeps the values needed (`ROLLBACK_TAG`, `PREV_REMOTE_SHA`, `BACKUP_FILE`). If the file is missing, `--rollback` errors with "no recoverable state — perform manual rollback by tagging the image and `git checkout`-ing on the remote".
- **Non-master branches**: pre-flight refuses any non-`master` branch.

## Verification (after the script lands)

1. **Dry run on a clone**: copy the prod stack to a throwaway VM, deploy a dummy commit, exercise the smoke prompt's `[r]ollback` path, confirm `:latest` and the running container revert.
2. **Live run** (this conversation's actual deploy): run `scripts/deploy.sh` with prompts on; verify each step's output matches expectations; on smoke success, confirm the public site loads.
3. **Rollback rehearsal** *not done in prod*: verify `--rollback` reads `/tmp/openpairing2-deploy.last` correctly by manually staging a fake state file and re-running.

## Non-goals (deliberately out of scope)

- CI integration. The user wants a hand-driven script today.
- Image push to a registry. The single-host model has no other consumer.
- Schema rollback automation. Migrations are additive; if a future deploy needs a true schema rollback, that's tournament-specific work, not deploy infrastructure.
- Slack/email deploy notifications. The existing `notify_failure` path in `db-backup.sh` is already wired; if requested later, the script can `curl` `/api/internal/...` like that script does.
