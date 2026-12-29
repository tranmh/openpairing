# OpenPairing2 - Architecture Documentation

## Overview

OpenPairing2 is a web-based chess tournament management system. It supports individual and team tournaments using Swiss and round-robin pairing systems.

## Tech Stack

- **Framework:** Next.js 15 (App Router, Server Components, Server Actions)
- **Language:** TypeScript 5
- **Database:** PostgreSQL 16 via Prisma ORM
- **Auth:** NextAuth.js v5 with credentials provider
- **UI:** Tailwind CSS + shadcn/ui components
- **Pairing:** bbpPairings.js (FIDE Dutch system)

## Project Structure

```
src/
├── app/                        # Next.js App Router pages
│   ├── (auth)/                 # Public auth pages (login, register)
│   ├── (dashboard)/            # Protected app pages
│   │   ├── tournaments/        # Tournament management
│   │   │   ├── [id]/           # Single tournament
│   │   │   │   ├── players/    # Player management
│   │   │   │   ├── pairings/   # Pairing interface
│   │   │   │   ├── results/    # Results entry
│   │   │   │   ├── standings/  # Rankings & tiebreaks
│   │   │   │   ├── reports/    # Print & export
│   │   │   │   └── edit/       # Tournament settings
│   │   │   └── new/            # Create tournament
│   │   ├── rating-lists/       # FIDE/national rating list management
│   │   └── settings/           # App settings
│   └── api/                    # REST API routes
│       ├── auth/               # Auth endpoints
│       ├── tournaments/        # Tournament CRUD API
│       │   └── [id]/players/   # Player list/create, update/delete, resort
│       │       └── bulk/       # Bulk player import (CSV)
│       └── rating-lists/       # Rating list import/search API
│           ├── route.ts        # GET (list) + POST (import)
│           ├── [id]/route.ts   # DELETE
│           └── search/route.ts # GET (search entries)
├── components/                 # React components
│   ├── ui/                     # shadcn/ui base components
│   ├── layout/                 # App shell (sidebar, header)
│   ├── rating-list/            # Rating list management components
│   │   ├── rating-list-tabs.tsx   # FIDE/National tabbed UI
│   │   ├── fide-import.tsx        # FIDE import buttons + file upload
│   │   ├── national-import.tsx    # National import with column mapping
│   │   └── rating-list-table.tsx  # Imported rating lists table
│   └── tournament/             # Tournament-specific components
│       ├── player-form.tsx     # Add/edit player side sheet
│       ├── player-table.tsx    # TanStack Table with sort/filter/column toggle
│       ├── player-search-modal.tsx # Rating list search for player form
│       └── player-import-dialog.tsx # CSV bulk import with column mapping
├── lib/                        # Business logic
│   ├── auth.ts                 # NextAuth configuration
│   ├── db.ts                   # Prisma client singleton
│   ├── utils.ts                # Utility functions
│   ├── validations/            # Zod schemas
│   ├── pairing/                # Pairing algorithms (Phase 3)
│   ├── tiebreak/               # Tiebreak calculations (Phase 4)
│   ├── export/                 # TRF, Excel, PDF (Phase 7)
│   ├── parsers/                # File parsers
│   │   └── csv-parser.ts      # CSV/TXT player import parser
│   └── rating-lists/           # FIDE & national rating list parsers
│       ├── constants.ts        # FIDE URLs, type labels, mappable fields
│       ├── fide-parser.ts      # Parse FIDE zipped XML files
│       └── national-parser.ts  # Parse CSV/TXT with column mapping
├── types/                      # TypeScript type extensions
└── generated/                  # Prisma generated client
```

## Data Model

The database schema is defined in `prisma/schema.prisma`. Key entities:

- **User** - App users with roles (ADMIN, ARBITER, VIEWER)
- **Tournament** - Central entity, supports Swiss/Round-Robin/Team variants
- **Player** - Tournament participants with ratings, titles, federation data
- **Team** / **TeamMember** - Team tournament support
- **Round** - Tournament rounds with status tracking
- **Pairing** - Individual game pairings (white/black/result)
- **TeamPairing** / **BoardPairing** - Team match pairings
- **TiebreakConfig** - Configurable tiebreak rules per tournament
- **RatingList** / **RatingListEntry** - Imported FIDE/national rating lists
- **OnlineGame** / **OnlineChatMessage** - Games played in the browser (online play): one game per pairing / board pairing with server-run clocks, written move by move under its own row lock; a finished game enters its result through the result entry and is mirrored into a `BroadcastGame` for spectators. Live updates go to the two players and arbiters over SSE from an in-process hub; a 1 s sweeper flags clocks — single replica, like the broadcast poller. See `src/lib/online/CLAUDE.md`

## Authentication & Authorization

- NextAuth.js v5 with JWT strategy
- Credentials provider (email/password with bcrypt)
- Role-based access: ADMIN (full), ARBITER (manage tournaments), VIEWER (read-only)
- First registered user automatically becomes ADMIN
- Middleware protects all dashboard routes

## Tournament Lifecycle

```
SETUP → IN_PROGRESS → COMPLETED
```

Within IN_PROGRESS, the round cycle is:
```
Round N: PENDING → PAIRED → IN_PROGRESS → COMPLETED → Round N+1
```

## Pairing Systems

1. **Swiss (Dutch)** - Uses `@echecs/swiss` library implementing FIDE Dutch system (C.04.3)
2. **Round Robin** - Berger table (circle method) via pure function in `src/lib/pairing/round-robin.ts`. All rounds generated at once. Supports single RR with sorting options (entered order, by rating, random).
3. **Manual** - Arbiter can override any pairing

### Manual Pairing Editing

After auto-generating pairings, the arbiter can enter "Edit Mode" to manually adjust:

- **Click-to-swap:** Click one player, then another, to swap their positions
- **Swap colors:** Flip white/black for any board
- **Drag-to-reorder:** Reorder boards via drag handles (@dnd-kit)
- **Add/remove players:** Insert unpaired players or remove players from pairings
- **Regenerate:** Delete and re-run the Swiss engine for the current round
- **Player exclusions:** Exclude players from specific rounds (affects regeneration)

All manual changes are tracked via `Pairing.isManual` flag. Changes are batched client-side and saved in a single API transaction.

### Pairings Checklist

A read-only diagnostic tab on the pairings page. Shows per-player:
- Color history across all rounds (W/B/bye)
- Float status (up/down based on score group comparison)
- Past opponents with results

Accessed via a "Checklist" button in the round selector toolbar. Data computed server-side via `GET /api/tournaments/[id]/checklist`.

### Standings & Tiebreaks

The tiebreak system uses an individual-function architecture:

- **Tiebreak functions** (`src/lib/tiebreak/`): Each tiebreak type is an independent function with signature `(ctx, playerId, params?) => number`
- **Context** (`context.ts`): Pre-computes player scores and opponent maps from rounds data, shared across all tiebreak functions
- **Registry** (`registry.ts`): Maps `TiebreakType` enum values to their calculation functions
- **Calculator** (`calculator.ts`): Orchestrator that loads tiebreak config, builds context, runs each tiebreak in priority order, handles Direct Encounter grouping, sorts players, and assigns ranks

Tier 1 tiebreaks implemented: Points, Buchholz (with cut/unplayed config), Sonneborn-Berger, Progressive Score, Direct Encounter, Performance Rating, Greater Number of Victories, Most Games as Black, Rating Sum/Average of Opponents, Manually Input.

**Tiebreak Config:** Two-panel drag-to-reorder UI on the tournament edit page (Tiebreaks tab). Available tiebreaks on the left, active on the right. Buchholz shows parameter inputs when active. Saves via `PUT /api/tournaments/[id]/tiebreaks`.

**Standings Page:** Server-rendered page at `/tournaments/[id]/standings` with round selector tabs (URL-based via `?round=N`). Calls `calculateStandings()` directly. Falls back to score + starting rank if no tiebreak config exists.

Default tiebreaks (Points, Buchholz, Sonneborn-Berger) are seeded when a tournament is created.

### Category Prizes

Arbiters configure age group and rating category prizes per tournament via a `CategoryConfig` model:

- **Age groups:** Defined by name + minimum birth year (e.g., "U14" = born 2013+). Standard FIDE presets available (U8–U20). Custom entries supported.
- **Rating categories:** Defined by name + rating ceiling (e.g., "Under 1600" = rating < 1600).

Category configuration lives on the tournament edit page ("Categories" tab). The standings page shows category tabs that filter the main standings by eligibility and re-number ranks.

API: `GET/PUT /api/tournaments/[id]/categories` (replace-all pattern, same as tiebreaks).
Filter logic: `src/lib/category/filter.ts` — pure function, no recalculation of tiebreaks.

### Round-Robin Pairing

Round-robin uses a standalone pure function (not the `PairingEngine` interface) since it's fundamentally different from Swiss:
- Deterministic schedule — all rounds generated at once
- No game history dependency — schedule is computed from player count alone
- Berger table / circle method algorithm

The function `generateRoundRobinSchedule(playerCount)` returns position-based pairings. The API maps positions to player IDs based on the tournament's `rrSortOrder` setting (rank, rating, or random).

When generating, the tournament's `rounds` field is auto-set to the correct count (n-1 for even, n for odd player count). Deleting any round in a RR tournament deletes all rounds.

### Koya Tiebreak

Available for round-robin tournaments. Sums points scored against opponents who achieved 50%+ of maximum score. Per FIDE regulations (C.02.13.4.4), uses a fixed threshold with no configuration.

Implementation: `src/lib/tiebreak/koya.ts`, registered in `src/lib/tiebreak/registry.ts`.

## Offline version (single binary)

The same code base also ships as one program file for Windows x64 and Linux x64 (`docs/plans/offline-single-binary.md`; rules for contributors: `src/lib/offline/CLAUDE.md`; user guide: `/help/offline`):

- **Profile:** `OPENPAIRING_PROFILE=offline` switches the app to PGlite (PostgreSQL compiled to WebAssembly, one session) in a data directory, with mail, web push, S3 and analytics off. Existing files reach offline code only through the named seams in `src/lib/offline/seams.json` (ESLint-enforced); outside the profile each seam returns at once.
- **Launcher** (`offline/launcher/`, a Node single executable application): unpacks the standalone build, Node, a Java runtime and the pairing engines into `app-<version>`, holds a write-once lock per data directory, backs the data up before every start after a change (and so before every migration), carries out a requested restore with the server stopped, starts the server child, opens the browser with a one-time sign-in link. Every way it ends has its own exit code (`src/lib/offline/launcher-exit-codes.ts`).
- **Sync:** a tournament or event is taken offline from openpairing.org (locked there), played on the laptop, uploaded and checked in (`src/lib/offline/sync*.ts`, routes under `api/offline/` and `api/{tournaments,events}/[id]/offline/`).
- **Venue network:** optionally other devices on the LAN read public pages, the kiosk and sign in with printed access slips; every route is classified for LAN peers (`src/lib/offline/lan-routes.ts`, default deny).
- **Tests:** `./e2e/run.sh --profile offline` (the api / ui specs on PGlite), `--driver sync` (hosted + offline server, and the shadow run comparing both profiles on real tournaments), `--driver binary [--target win-x64]` (the real binary; Windows in a local VM).

## Implementation Phases

1. Foundation & Auth (complete)
2. Player Management, Rating Lists & Bulk Import (complete)
3. Swiss Pairing Engine (complete — core pairing, manual editing, pairings checklist)
4. Standings & Tiebreaks (Phase 4.1 complete — engine, config UI, standings page; Phase 4.2 complete — category prizes)
5. Round-Robin Tournaments (Phase 5.1 complete — Berger table, sort options, Koya tiebreak, UI integration)
6. Team Tournaments
7. Reports & Export
8. chess-results.com Integration
9. Polish & Advanced Features

## Running Locally

```bash
# Start PostgreSQL
docker compose up -d

# Install dependencies
npm install

# Run migrations
npx prisma migrate dev

# Start dev server
npm run dev
```
