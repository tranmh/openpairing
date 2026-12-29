# MVP Recommendation: swiss-manager vs openpairing

## Context

Two vibe-coded chess tournament management repos need to be evaluated to pick one as the MVP foundation. Both implement Swiss pairing, standings, player management, and reporting -- but with very different scope and architecture.

## Recommendation: **swiss-manager**

## Side-by-Side Comparison

| Dimension | swiss-manager | openpairing |
|---|---|---|
| **Stack** | Next.js 16 fullstack (TS only) | Go backend + Next.js 14 frontend |
| **Services to run** | **2** (app + PostgreSQL) | **6** (API, chess server, worker, frontend, PostgreSQL, Redis, MinIO) |
| **Languages** | TypeScript only | Go + TypeScript + Java (JaVaFo) |
| **ORM / DB** | Prisma 7 (type-safe, auto-migrate) | Raw pgx (manual SQL migrations) |
| **LOC** | ~30K TS | ~360 files (199 Go + 145 TS) |
| **Commits** | 308 | 94 |
| **Tournament types** | Swiss, Round Robin, Team Swiss, Team RR | Swiss, RR, Knockout, Team, Arena, Scheveningen, Keizer, WAM |
| **Pairing engine** | bbpPairings (FIDE Dutch) | JaVaFo + bbpPairings + 7 built-in |
| **Tiebreaks** | 26+ types | 90+ types |
| **UI completeness** | 7 dashboard sub-sections, all functional | Some pages are stubs/TODOs |
| **Reports** | 10+ printable reports, Excel export | TRF/PGN/PDF export |
| **Online chess play** | No | Yes (WebSocket game server) |
| **Federation sync** | No (manual rating list import) | Yes (FIDE, DSB, ÖSB, SSB live sync) |
| **Payments** | No | Stripe integration |
| **Tests** | 26 focused algorithm tests | 20+ backend + 224 frontend tests |
| **TODOs in code** | 0 | 11 across 8 files |
| **Deployment ready** | Needs Dockerfile (~15 min) | Full Docker Compose + systemd |

## Why swiss-manager wins for MVP

### 1. Operational simplicity
- **2 services** (Next.js + PostgreSQL) vs **6 services** (+ Redis + MinIO + Java runtime)
- Single language (TypeScript) vs three (Go + TS + Java)
- Can deploy to Vercel, Fly.io, Railway, or any VPS with `npm start`

### 2. Right-sized feature scope
- Covers exactly what an arbiter needs: create tournament, manage players, generate pairings, enter results, calculate standings, export reports
- Does NOT carry: online play, payment processing, email campaigns, federation API workers, push notifications, fairplay monitoring -- none of which are MVP

### 3. Better code quality for iteration
- Prisma ORM = every DB query is type-checked at compile time (vs raw SQL in openpairing)
- Clean modular `src/lib/` with pure functions per domain (tiebreaks, pairings, categories, prizes, exports)
- Zero TODOs in source code -- features are either done or not started
- Adding a feature touches 1-2 files, not 3-4 layers

### 4. More complete UI
- 7 fully functional dashboard sections (edit, players, teams, pairings, standings, reports, public view)
- Player bulk import (CSV, Excel, XML, rating lists)
- Public tournament views with custom slugs
- 10+ printable report types with customizable layouts

### 5. Dev velocity signal
- 308 commits vs 94 -- 3x more iteration, suggesting more refinement

## What swiss-manager needs to ship

| Task | Effort |
|---|---|
| Add Next.js Dockerfile (multi-stage build) | ~15 min |
| Create `.env.example` with required vars | ~10 min |
| Bundle bbpPairings binary in Docker image | ~15 min |
| Improve generic error responses in ~8 API routes | ~1 hour |
| **Total** | **~2 hours** |

## What openpairing would need (for comparison)

| Task | Effort |
|---|---|
| Close UI gaps (tournament mgmt pages, result entry, standings) | Days |
| Fix registration service TODOs | Hours |
| Complete player list / standings frontend | Hours |
| Fix WAM subsystem bugs | Hours |
| Simplify deployment (remove MinIO/Redis for non-online use?) | Days |
| End-to-end testing of full tournament flow | Hours |
| **Total** | **~1-2 weeks** |

## When openpairing would be the better choice

If the goal changes to include **online chess play** (live games via WebSocket), **federation API integration** (auto-sync FIDE/national ratings), or **payment processing**, openpairing already has that infrastructure. But for a tournament management MVP focused on OTB (over-the-board) tournaments, that scope is liability, not advantage.

## Key files in swiss-manager

- `prisma/schema.prisma` -- 17 models, single source of truth for the domain
- `src/lib/pairing/bbp-engine.ts` -- Swiss pairing via bbpPairings (FIDE Dutch)
- `src/lib/tiebreak/calculator.ts` -- Core standings calculation engine
- `src/lib/pairing/trf-writer.ts` -- TRF serialization bridging domain model to pairing engine
- `src/app/api/tournaments/[id]/rounds/[roundNumber]/pairings/route.ts` -- Pairing generation API

## Verification plan

1. `cd ~/work/swiss-manager && npm install && npm run build` -- confirm it builds
2. `docker compose up -d` -- start PostgreSQL
3. `npx prisma migrate deploy` -- apply migrations
4. `npm run dev` -- start dev server
5. Walk through: create tournament -> add players -> generate round 1 pairings -> enter results -> view standings
6. `npm test` -- run test suite
