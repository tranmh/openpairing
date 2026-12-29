# Tournament Pictures — Banner + Photo Gallery

## Context

Tournaments currently have **no way to attach images**. The `Tournament.heroImageUrl` column exists but is fully dormant (stored + returned by the public API, never rendered, no upload path). The app has no persistent file storage at all — every existing "upload" (descriptions, rating lists, PGN, TRF) is parsed-and-discarded or ingested as text into PostgreSQL. There is no object storage, no `sharp`, no S3 client.

This feature adds:
- A **single banner** per tournament (finally wiring up `heroImageUrl` as a fallback) and a **modest photo gallery** (≤20 approved images, ≤5 MB each, optional caption + ordering).
- **S3-first storage with filesystem fallback**, plus **MinIO in Docker** for local/dev.
- **Player uploads** via the existing magic-link portal, gated by **moderation** (player photos land as `PENDING` until an arbiter approves) and **EXIF stripping** for privacy.

Decisions captured from the user: purpose = banner + gallery; storage = S3 with filesystem fallback + MinIO docker; access = arbiters + players upload, public sees approved; constraints = modest (≤20 imgs, ~5 MB, caption + ordering).

This feature is **tournament-type-agnostic** — banner/gallery apply uniformly to all seven `TournamentType` values with no per-type branching, satisfying the seven-types sweep with no exclusions.

> Implementation runs in a dedicated **git worktree** (per repo workflow rule), agentically, after approval.

---

## 1. Storage abstraction — `src/lib/storage/`

New, reusable provider layer (first persistent-blob storage in the app):

- `types.ts` — `StorageProvider` interface: `put(key, body, contentType)`, `get(key): {body, contentType}`, `delete(key)`, `exists(key)`.
- `s3-provider.ts` — uses **`@aws-sdk/client-s3`** (works against AWS *and* MinIO via `endpoint` + `forcePathStyle: true`). Lazily creates the bucket if missing (avoids a manual `mc` step).
- `fs-provider.ts` — writes under `STORAGE_DIR` (defaults to `./storage`, mirrors the `BACKUP_DIR` pattern in `src/lib/jobs/db-backup.ts`).
- `index.ts` — `getStorage()` singleton. Picks S3 when `S3_BUCKET`/`S3_ENDPOINT` env are present, else **falls back to filesystem**. Pattern mirrors `src/lib/db.ts` singleton.

Image processing helper `src/lib/storage/image.ts` using **`sharp`** (don't reinvent): decode-to-validate (reject anything sharp can't parse), **strip EXIF** (privacy — critical for player uploads), auto-rotate, resize to a max long edge (e.g. 2048px) re-encoded as WebP, and generate a thumbnail variant (~480px). Returns `{full, thumb, width, height, bytes}`.

Storage key scheme: `tournaments/{tournamentId}/{imageId}/full.webp` and `/thumb.webp`.

New deps: `@aws-sdk/client-s3`, `sharp`. Env additions documented in `.env.example`: `STORAGE_DRIVER` (auto|s3|filesystem), `STORAGE_DIR`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL` (optional). Add to `src/lib/env-validation.ts` as **optional** (filesystem fallback means none are required).

## 2. Docker — MinIO

In `docker-compose.yml`: add a `minio` service (`minio/minio:latest`, ports 9000/9001, `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` env with dev defaults, resource limits matching siblings) under the default profile, plus a `minio_data:` named volume. Bucket auto-created by the S3 provider on first use. Update `.env.example` with the MinIO vars.

## 3. Data model — Prisma

New model `TournamentImage` (migration impact: **additive only** — new table + two enums + relation; no changes to existing columns; `migrate dev` takes a brief metadata lock; rollback = drop table/enums):

```
TournamentImage {
  id, tournamentId (FK, onDelete: Cascade)
  kind            ImageKind     // BANNER | GALLERY
  status          ImageStatus   // APPROVED | PENDING | REJECTED
  storageKey, thumbKey, contentType, sizeBytes, width, height
  caption?        (≤200 chars, sanitized)
  sortOrder       Int @default(0)
  uploadedByUserId?  (FK User, SetNull)   // arbiter
  uploadedByPlayerId? (FK Player, SetNull) + uploadedByEmail?  // portal
  createdAt, updatedAt
  @@index([tournamentId, kind, status])
}
```

Add `images TournamentImage[]` relation to `Tournament`. Banner = at most one `APPROVED kind=BANNER`. Keep `heroImageUrl` as an **external-URL fallback** rendered only when no uploaded banner exists.

## 4. Validation — `src/lib/validations/tournament-image.ts`

Zod schemas (mirrors existing `src/lib/validations/` style): `imageUploadMetaSchema` (kind, optional caption), `imagePatchSchema` (caption, sortOrder, status). Shared constants: `MAX_IMAGE_BYTES = 5MB`, `MAX_GALLERY_IMAGES = 20`, `MAX_PENDING_PER_PLAYER = 5`, accepted MIME `jpeg|png|webp`.

## 5. API routes

**Arbiter (dashboard)** — guarded by `requireTournamentAccess()` + `requireConfigPermission()` (mutations) / `requireTournamentReadAccess()` (GET), per `src/app/api/CLAUDE.md`:
- `POST   /api/tournaments/[id]/images` — multipart (FormData `file` + `kind` + `caption`), size/MIME/magic-number check, sharp-process, store, create row `APPROVED`. Enforces ≤20 gallery cap (no silent truncation — 409 with clear error). Banner upload replaces existing banner. `logAudit()` like other mutations.
- `GET    /api/tournaments/[id]/images` — list all incl. PENDING (management view).
- `PATCH  /api/tournaments/[id]/images/[imageId]` — caption / sortOrder / approve|reject / promote-to-banner.
- `DELETE /api/tournaments/[id]/images/[imageId]` — delete row + storage objects (full + thumb).

**Player (portal)** — guarded by `getPortalEmail(tournament.id)` (pattern from `src/app/api/public/tournaments/[slugOrId]/portal/route.ts`), rate-limited via `src/lib/rate-limit.ts`:
- `POST /api/public/tournaments/[slugOrId]/images` — GALLERY only, status `PENDING`, records `uploadedByEmail`/`uploadedByPlayerId`, enforces per-player pending cap.

**Public serving + listing** (anonymous):
- `GET /api/public/tournaments/[slugOrId]/images` — APPROVED only (+ banner), ordered by `sortOrder`.
- `GET /api/tournaments/[id]/images/[imageId]/file?variant=full|thumb` — streams bytes via `getStorage().get()`. Serves APPROVED to anyone; PENDING/REJECTED only to authorized managers (so arbiters preview the moderation queue). `Cache-Control: public, max-age=31536000, immutable` for approved (keys are content-addressed by imageId).

## 6. UI

- **Dashboard tab "Media"** — add to `src/lib/tournament/...` tab config (`tournament-tabs.ts`) gated by `canAccessConfig`; new `src/components/tournament/tournament-media-manager.tsx`: banner upload/preview, gallery grid with **@dnd-kit** drag-reorder (already a dep), caption edit, **moderation queue** (approve/reject PENDING), delete. Dropzone uploads via FormData; toasts via `sonner`.
- **Public view** — render banner as hero background in `src/components/public/public-tournament-chrome.tsx` (extend its props with the banner URL; fall back to `heroImageUrl`); add a **"Photos" gallery section/tab** on `src/app/public/tournaments/[slugOrId]/page.tsx` showing APPROVED images (thumb grid → lightbox), using `next/image` against the same-origin `/api/.../file` path (allowed by default, no `next.config` remote-patterns needed).
- **Player portal** — add an "Add photos" control on the portal page that posts to the player upload route and shows "pending approval" status.

## 7. Cross-cutting

- **i18n**: new `tournamentImages` namespace added to **all** `messages/*.json` (de, en, fr, ro — and any additional locale files present); client `useTranslations()`, API `getTranslations("common")` for errors. Add the Media tab label to `tournamentNav`.
- **Tournament deletion**: extend the tournament `DELETE` route to remove the storage prefix for that tournament (rows cascade automatically).
- **Backups**: `TournamentImage` is **excluded** from `src/lib/backup.ts` snapshots, matching the existing precedent for `broadcastSources` (external/transient binary assets are not part of the JSON config+results backup). A restore re-uses whatever blobs still exist in storage; it neither backs them up nor wipes them. Documented inline in `TOURNAMENT_CHILD_MODELS`. *(Revised from the original "include metadata" plan after finding the broadcast precedent — dangling metadata rows would 404.)*

## 8. Tests (TDD — write failing tests first, then implement)

- `src/lib/storage/__tests__/` — fs-provider round-trip; image processing (rejects non-images, strips EXIF, resizes, thumbnail, enforces 5 MB).
- `src/lib/validations/__tests__/` — upload/patch schema edge cases.
- API route tests — arbiter upload (cap enforcement, banner replace), player PENDING upload + per-player cap, moderation approve/reject, auth guards (anonymous blocked on mutations, foreign arbiter read-only), file serving status gating.
- Real-world fixtures: `__tests__/fixtures/real/` sample JPEG/PNG/WebP with EXIF GPS (to prove stripping) + `crafted/` (oversized, truncated, polyglot/non-image) per the fixtures convention.
- e2e (`e2e/`, `ui` project): arbiter uploads banner + gallery image → appears on public view; player uploads → not public until approved.

## Verification

1. `docker compose up -d` (brings up Postgres + MinIO), `npx prisma migrate dev --name tournament_images`, `npx prisma generate`.
2. `npm test` (unit + API) and `npx vitest run src/lib/storage`.
3. `npm run dev`: as arbiter upload a banner + a gallery photo → confirm banner on dashboard hero and public hero, gallery on public "Photos". As a portal player upload a photo → confirm it's PENDING (not public) and appears in the arbiter moderation queue → approve → confirm it goes public.
4. Flip storage to filesystem (unset S3 env) and re-run upload/serve to prove the fallback works.
5. `npm run test:e2e:ui` for the gallery e2e; `npm run lint` + `npm run build`.
