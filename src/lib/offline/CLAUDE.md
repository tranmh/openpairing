# src/lib/offline — the offline profile and the single binary

The plan, every decision and every finding: `docs/plans/offline-single-binary.md`. User guide: `/help/offline` (`src/app/help/offline/`). Manual checks: `docs/qa/offline-binary.md`.

## Rules a contributor must know

- **One code base, no side effects on the hosted site.** Offline code lives in `src/lib/offline/`, `src/components/offline/`, `src/app/**/offline/**`, `src/app/(dashboard)/sync/`, the launcher in `offline/`. Anything else imports offline code only at a **named seam** (`seams.json`, ESLint rule `offline/seams` in `seams-lint.mjs`): a new importer fails lint until it is listed there with its reason, and so does a listed file that stopped importing. A seam is one call into this folder, never logic written in place, and returns at once outside the profile (`isOfflineProfile()` in `profile.ts`).
- **Finding 31 / 69 — no run-time path in a traced module.** Next traces every `path.join` / `fs` call it can resolve into the standalone. A path computed at run time (the data directory, the backups folder …) in a module the server imports must carry `/*turbopackIgnore: true*/` in the call (`path.join(/*turbopackIgnore: true*/ root, "x")`), else the build drags the whole project into the standalone (`node scripts/check-standalone.mjs <standalone>` catches it).
- **PGlite is ONE session.** Every caller shares one connection (`pglite.ts`, `prisma-adapter.ts`). A query issued outside a running interactive transaction waits for it while the transaction waits for that query: the client wrapper (`client.ts`) refuses it with `QueryInsideTransactionError` instead of hanging. Batch long work (rating lists: 5 000 rows a transaction) so the app stays usable.
- **The disk must not fill.** A full disk while PostgreSQL creates a WAL segment hangs PGlite for good (measured, Phase 5 C). `disk-guard.ts` refuses every write below 100 MB free with 507 `DISK_ALMOST_FULL` (proxy → `/api/offline/disk-full`); keep new write paths behind the proxy (they are, as long as they are non-GET routes).
- **The LAN route table** (`lan-routes.ts`): every page and route of the app is classified for a peer on the venue network (`public`, `session` with the roles that may hold a LAN session, `loopback-only`, `secret`); default deny — `__tests__/lan-routes.test.ts` fails for a new route without a rule. `loopback-only` must equal the request guard's list (`request-guard.ts`). Never ADMIN / SUPER_ADMIN from the LAN.
- **The sync payload classification** (`sync-columns.ts`): every Tournament column and every model below a tournament is decided — carried by a push, kept online, or never touched — and pinned against Prisma (`__tests__/sync-columns.test.ts`). A new column or model fails there until it is decided. The nine sync columns of `Tournament` / `Event`, `Tournament.remoteLeagueSeason` (`SYNC_COLUMNS_OMIT`) and `Team.squadSnapshot` (`DB_GLOBAL_OMIT` in `src/lib/db.ts`) are omitted from every Prisma answer; a read that needs one selects it explicitly (or says `omit: { col: false }`).
- **New routes** under `api/offline/` go into `src/lib/mcp/api-catalog.ts` `EXCLUDED_ROUTES` (reason `offline-page` / `internal`) and, when they are the owner's page actions, `COOKIE_ONLY_ROUTES` in `src/lib/api-token/scope.ts`; they answer 404 in the hosted profile.
- **Launcher-level operations** (`backups/`: backup, restore, retention) run in the launcher with the lock held and the server stopped; the server only lists them and writes a restore request. Plain `node:fs`, no Next / Prisma imports (the launcher bundles them). Windows sharing errors (EPERM / EACCES / EBUSY from a scanner or indexer) are retried with a bounded budget — `backups/fs-retry.ts`, the one definition, also used by the lock.
- **Exit codes**: one table, `launcher-exit-codes.ts` (code, key, DE / EN cause and action). The launcher, its `--help` and the user guide all render it; never write an exit code or its text elsewhere.
- **Code signing** (plan, "Code signing"): `scripts/offline/sign.sh` signs (Windows: Authenticode via osslsigncode; Linux: a detached `<file>.sig`) with the key pair of `scripts/offline/sign-setup.sh`, kept OUTSIDE the repository (`OPENPAIRING_SIGN_DIR`, default `~/.config/openpairing/signing`) — never write a key, certificate or fingerprint into the repo. The manifest's `signed` means "no SmartScreen hint": true only with `OPENPAIRING_SIGN_TRUSTED=1` (a CA certificate), never for self-signed (`signatureState` in `package-binary.ts`). New manifest fields stay optional: old and new apps read the same `manifest.json`.
- **Test aids** (`test-aids.ts`, the PGlite test socket) exist only in a build made with `OPENPAIRING_TEST_AIDS_BUILD=1` (inlined at build time); `scripts/build-offline.mjs` drops it, so the binary never has them.

## How to run the suites

| Suite | Command |
|---|---|
| unit | `npx vitest run src/lib/offline offline` |
| api / ui e2e in the offline profile | `./e2e/run.sh --driver api --profile offline` (`--driver ui`; `--start-dev` for `next dev`) |
| two servers (hosted + offline standalone) | `./e2e/run.sh --driver sync` |
| the binary, Linux | `./e2e/run.sh --driver binary` (no network inside; a 400 MB tmpfs for the full-disk spec) |
| the binary, Windows VM | `./e2e/run.sh --driver binary --target win-x64` (VM scripts in `scripts/offline/winvm/`, their data in `OPENPAIRING_WINVM_DIR`; set up by `scripts/bootstrap-deploy.sh`) |
| the shadow run (offline vs hosted on real fixtures) | `./e2e/run.sh --driver sync -- --grep @shadow` |
| PGlite kill -9 / power-cut checks | `npx tsx scripts/offline/pglite-crash-test.ts` |
| build | `node scripts/build-offline.mjs [--targets linux-x64]`, then `node scripts/check-standalone.mjs node_modules/.cache/openpairing-offline/standalone` |
| signing | `npx vitest run scripts/offline/__tests__/sign.test.ts` (skips without osslsigncode); a signed build: `OPENPAIRING_SIGN_COMMAND=$PWD/scripts/offline/sign.sh node scripts/build-offline.mjs`, check: `scripts/offline/sign.sh --verify <file> <target>`; deploy flow: `bash scripts/__tests__/deploy-offline-downloads.test.sh` |
