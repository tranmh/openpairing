# OpenPairing

OpenPairing is a web application for running chess tournaments: registration, pairings, result entry, standings, reports and public result pages, for individual and team events and for team leagues. It is built with Next.js, TypeScript, Prisma and PostgreSQL. A hosted instance runs at <https://openpairing.org>.

This repository is a snapshot mirror: development happens in a private repository, and each release is published here as one commit. See [CONTRIBUTING.md](CONTRIBUTING.md) for what that means for pull requests.

## Features

- **Tournament types**

  | Type | Format |
  |---|---|
  | `SWISS` | Individual Swiss |
  | `ROUND_ROBIN` | Individual round robin (Berger tables) |
  | `WAM` | Small round-robin groups |
  | `KNOCKOUT` | Individual knockout, single or double elimination |
  | `SWISS_TEAM` | Team Swiss |
  | `RR_TEAM` | Team round robin |
  | `KNOCKOUT_TEAM` | Team knockout, single elimination |

  Stages can be combined, for example groups followed by a knockout.
- **Pairing engines**: bbpPairings (default) or JaVaFo for Swiss pairings, with manual editing of pairings.
- **Tiebreaks**: configurable order, including Buchholz variants, Sonneborn-Berger, direct encounter, performance rating and Koya, plus team tiebreaks.
- **Import and export**: TRF, SwissChess `.SWT`, Excel reports, DWZ export for rated German events, CSV player import.
- **Rating lists**: the DSB (DWZ) and FIDE lists, with scheduled synchronisation.
- **Public pages**: pairings, standings, crosstables and player pages, a kiosk mode for the playing hall, and web push notifications for followed players, teams and tournaments.
- **Team leagues**: seasons and divisions, clubs, squads and lineups, match reports by team captains, postponements.
- **Online play**: games played in the browser with server-run clocks, including Chess960.
- **Offline edition**: the same application as a single program file for Windows x64 and Linux x64, with synchronisation to a hosted server.
- **Interfaces**: a REST API with personal API tokens and an [MCP server](docs/mcp-endpoint.md) at `/api/mcp`.
- **Languages**: 31 locales; German is the default.

### Accounts and rights

There is one kind of account: everyone can play and run their own tournaments. Rights apply per tournament: its creator directs it and can add other accounts as arbiters; nobody else can change it. `ADMIN` (all tournaments, user management) and `SUPER_ADMIN` (additionally promoting admins and the system administration) come on top.

Details: [docs/plans/one-account.md](docs/plans/one-account.md).

### Kiosk mode

Open `/public/kiosk/<slug>/setup` (no login) to configure a full-screen display for a TV or projector: which views to show, rotation, polling interval and optional external pages. The configuration is held entirely in the URL. For individual tournaments, `submit=1` lets players enter results at the screen; an arbiter approves each one before it counts. Details: [docs/plans/kiosk-mode.md](docs/plans/kiosk-mode.md), [docs/qa/kiosk-mode.md](docs/qa/kiosk-mode.md).

## Requirements

- Node.js 22 or later, with npm (CI and the Docker image use 22)
- Docker with Compose, for PostgreSQL 16 and the MinIO image storage
- Java, only for the JaVaFo engine

`npm run install-bbp` downloads a prebuilt bbpPairings binary; upstream provides them for Linux and Windows on x86.

## Trying it out locally, without Docker

```bash
npm ci
npx prisma generate
npm run install-bbp           # pairing program, into bin/
npm run dev:local             # http://localhost:3000
```

This starts the app in development mode on its own embedded database in `.local-dev/`, with test accounts. No mail is sent: links appear in the terminal. Sign in as `leitung@test.local`, `schiedsrichter@test.local`, `anna@test.local` or `admin@test.local`, password `Testtest123!`.

## Development set-up

```bash
cp .env.example .env
docker compose up -d          # PostgreSQL on :5432, MinIO on :9000
npm ci
npx prisma generate
npx prisma migrate deploy     # apply the existing migrations
npm run install-bbp           # bbpPairings, into bin/
npm run install-javafo        # optional: JaVaFo, needs Java
npm run seed                  # optional: demo data
npm run dev                   # http://localhost:3000
```

Before the first start, edit `.env`:

- Set `AUTH_SECRET` to a random value, for example from `openssl rand -base64 32`.
- Set `DWZ_SYNC_ENABLED=false` and `FIDE_SYNC_ENABLED=false` unless you want the server to download the full rating lists.

`docker compose up -d db` starts PostgreSQL alone; tournament image uploads then need `STORAGE_DRIVER=filesystem`.

**First admin.** The seed and every server start create a `SUPER_ADMIN` account if it is missing and write its generated credentials to `admin.yml` in the project root (ignored by git). To choose them yourself, create `admin.yml` with `email:` and `password:` first. `npm run bootstrap-admin` runs the same step by hand. The password must be changed at the first login.

The [Makefile](Makefile) wraps these steps. `make setup` does the first-time set-up (including both engines and Playwright's Chromium), `make doctor` reports missing prerequisites, and `make` lists all targets.

## Tests

```bash
npm test                              # unit tests (Vitest)
npx vitest run src/lib/pairing        # one directory
npm run lint
npx next typegen && npm run typecheck
npm run test:integration              # needs a database; use a throwaway one
npm run test:e2e                      # Playwright, against a production build
```

The end-to-end suite is described in [e2e/CLAUDE.md](e2e/CLAUDE.md).

Some test fixtures with real data are not part of the public repository. The tests that read them skip when the files are absent.

## Self-hosting

The [Dockerfile](Dockerfile) builds the application image, and the container applies pending database migrations when it starts. [docker-compose.yml](docker-compose.yml) holds the full stack under the `prod` profile, with [Caddy](Caddyfile) as reverse proxy. [scripts/deploy.sh](scripts/deploy.sh) is the deployment script of openpairing.org.

These files describe the openpairing.org installation. Adapt at least the following for your own:

- the host names in `Caddyfile`, and the external Docker network `edge` in `docker-compose.yml`
- all passwords and secrets in `.env`
- `PRODUCTION_BASE_URL` in `src/lib/url/server-base-url.ts`: links in emails and QR codes use this constant in production, not an environment variable
- the operator details on the imprint and privacy pages
- the source code links, if you run a modified version (see [License](#license))

## Documentation

- `/help` in the running application: user guide
- [CODEMAP.md](CODEMAP.md): what each directory contains
- [docs/architecture.md](docs/architecture.md): architecture overview
- [docs/plans/](docs/plans/): design and implementation plans
- [docs/qa/](docs/qa/): manual test checklists per feature
- [docs/mcp-endpoint.md](docs/mcp-endpoint.md): MCP server and API tokens

## Contributing and security

Bug reports, proposals and pull requests are welcome; start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## License

Copyright (C) 2026 Minh Cuong Tran and the OpenPairing contributors

OpenPairing is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). The full text is in [LICENSE](LICENSE). Under section 13, whoever runs a modified version for users over a network must offer those users the corresponding source code of that version.

Third-party components and data under other licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
