# e2e — Playwright

Lives at the repo root (`/e2e/`, NOT `/tests/e2e/`).

## Layout

```
e2e/
  playwright.config.ts        # projects: api (default), ui (browser), push-firefox / push-chromium (opt-in)
  run.sh                      # runner — use this, not raw `npx playwright`
  global-setup.ts, global-teardown.ts
  tests/
    api/<feature>/*.spec.ts   # API project specs
    ui/<feature>/*.spec.ts    # UI project specs
  helpers/                    # shared helpers — reuse, don't fork
  fixtures/
    base.ts                   # base fixture — extend, don't replace
  drivers/                    # per-driver setup
  data/                       # test data
```

## Projects

- **`api`** (default) — no browser. Fast. Use for endpoint contract tests.
- **`ui`** — browser. Use for user flows + screenshot snapshots.
- **`binary`**, **`sync`** — opt-in, only through `run.sh --driver binary` / `--driver sync` (their own runners start the servers; no global setup, one worker): the offline single-file binary (`tests/binary/`) and the offline sync between two servers (`tests/sync/`).
- **`push-firefox`**, **`push-chromium`** — opt-in, never part of `api` / `ui`: web push with a real push service (`tests/push-real/`). Needs the internet, the `VAPID_*` variables on the dev server and `npx playwright install firefox chromium`. Firefox runs headless; Chromium needs a window (`xvfb-run -a ./e2e/run.sh --driver push-chromium` without a display). The tournament is driven through the API driver.

## Commands

```bash
npm run test:e2e              # full suite, against a production build (the gate)
npm run test:e2e:api          # api project only (production build)
npm run test:e2e:ui           # ui project only (production build)
./e2e/run.sh --driver api --start-server   # equivalent of test:e2e:api
./e2e/run.sh --start-server --no-build -- tests/api/foo.spec.ts   # reuse the last build
./e2e/run.sh --start-dev -- tests/api/foo.spec.ts   # against the dev server
./e2e/run.sh --driver push-firefox    # real web push delivery (opt-in)
./e2e/run.sh --profile offline        # the api specs against the offline build on PGlite (production build)
./e2e/run.sh --profile offline --start-dev   # ... against `next dev` in the offline profile
./e2e/run.sh --driver sync            # the offline sync: hosted + offline server of the shipped standalone
./e2e/run.sh --driver binary [--target win-x64]   # the offline single-file binary (Linux / Windows VM)
```

### Flags

| Flag | Applies to | Effect |
|---|---|---|
| `--driver api\|ui` | default, offline | Playwright project (default `api`) |
| `--driver binary [--target linux-x64\|win-x64]` | — | `exec`s `e2e/binary/run-binary.sh` before anything else |
| `--driver sync` | — | `exec`s `e2e/sync/run-sync.sh` before anything else |
| `--profile offline` | api / ui | server in the offline profile (PGlite, fresh data dir, test socket); always its own server |
| `--start-server` | default, offline | production build (`.next-e2e` / `.next-e2e-offline`) + `next start`; the default when nothing answers (offline: always the default) |
| `--no-build` | `--start-server`, binary, sync | reuse the last build |
| `--start-dev` | default, offline | `next dev` (default profile: reuses a server already answering) |
| `--headed` | ui | visible browser |
| `-- <args>` | all | passed to Playwright |

## The server under test

- **`--start-server`** (the npm scripts; also what `run.sh` does when nothing answers at `BASE_URL`): `next build` into `NEXT_DIST_DIR` (default `.next-e2e`, so `.next` / `.next/dev` stay untouched; `src/lib/build-dist-dir.ts`), then `next start`. It always builds; pages and feeds with `revalidate` bake data in at build time, so an "unchanged sources" skip would not be reliable. `--no-build` reuses the last build on purpose. It refuses a port that already answers: a gate tests the server it built. `next build` rewrites `next-env.d.ts` and `tsconfig.json`; the script puts both back.
- **`--start-dev`**: `next dev` (a server already answering at `BASE_URL` is used). Next restarts a dev server near its heap limit ("approaching the used memory threshold"); a run that hit it fails with that cause named, because requests in flight were reset.
- **Neither, with a server already up**: that server is used as it is.
- Environment of a server the script starts: `NEXTAUTH_URL` / `APP_URL` = `BASE_URL`, `PORT`, `ADMIN_NOTIFICATION_ENABLED=false`, and the DWZ / FIDE syncs off. A production server additionally gets a random per-run `AUTH_SECRET` = `NEXTAUTH_SECRET` and `QR_SECRET` (production refuses to sign without them; the helpers read the same variables first) and `AUTH_TRUST_HOST=true`. Each is set only when not already in the environment.
- Production behaves differently in places, and the specs allow for it: the session cookie is `__Secure-authjs.session-token` with `Secure` (Chromium and Playwright accept it on `http://localhost`), and every absolute link the server builds (`getServerBaseUrl`: mails, verify redirects, QR codes) points to `https://openpairing.org`. Specs must never follow such a link: the verify calls use `maxRedirects: 0`, and the portal driver sets its cookie itself.
- Logs: the server log and the build log go to per-run files under `$TMPDIR`, with the worktree, port, profile and mode in the name (`E2E_SERVER_LOG`, or its older name `E2E_DEV_LOG`, names the server log instead). Their paths are printed, and so is the server's peak resident memory at the end, followed by the Playwright summary again.
- Teardown: the build, the server and Playwright each run in their own process group (`e2e/process-group.sh`, shared with the offline runners). On pass, fail, Ctrl-C or SIGTERM the script stops exactly those groups, SIGTERM first and SIGKILL after 10 s.
- **`--profile offline`** (docs/plans/offline-single-binary.md): the server starts before the database checks (it creates the PGlite database and opens the test socket, `OPENPAIRING_PGLITE_SOCKET_PORT`, which `helpers/db-admin.ts` reaches as `DATABASE_URL`); port `E2E_OFFLINE_PORT` (3100), socket `E2E_OFFLINE_SOCKET_PORT` (55432), a fresh data directory (`E2E_OFFLINE_DATA_DIR`, removed on exit unless `E2E_OFFLINE_KEEP_DATA=1`). Production mode builds the OFFLINE build (`OPENPAIRING_BUILD=offline`) into `.next-e2e-offline` with `OPENPAIRING_TEST_AIDS_BUILD=1` — inlined at build time, the only production build that accepts the test socket (`src/lib/offline/test-aids-config.ts`; `scripts/build-offline.mjs` drops the variable, so the binary never does) — and runs `next start` with `OPENPAIRING_PROFILE=offline`. `next start`, not the standalone `server.js`, because the socket package is a dev dependency kept out of every standalone; the shipped standalone is what `--driver binary` and `--driver sync` (`e2e/sync/hosted-server.sh`) run. In production the offline profile takes the run's `AUTH_SECRET` (environment before data directory) and builds links from `NEXTAUTH_URL` (`offlineBaseUrl`, not `https://openpairing.org`). Skips: `e2e/offline-profile.ts`.
- Run directly, `npx playwright test` uses a server that answers at `BASE_URL`, or else starts `npm run dev` through its `webServer`. That is a convenience for single specs and is not the gate. `run.sh` sets `E2E_SERVER_STARTED`, which turns `webServer` off.

## Conventions

- Reuse `e2e/helpers/` and `e2e/fixtures/base.ts`. Don't introduce a parallel harness — extend the existing one.
- Screenshot snapshots are committed; rebaseline only when the change is intentional and reviewed.
- Specs for a feature go under `tests/{api,ui}/<feature>/`, mirroring the feature shape.
