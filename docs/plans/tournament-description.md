# Tournament Description (rich text + file upload)

## Context

Tournaments currently have a single nullable `remarks` String field on the `Tournament` model (prisma/schema.prisma:390), rendered on the public page with a custom `#`-prefix convention that hides most lines (src/app/public/tournaments/[slugOrId]/page.tsx:178). Arbiters need a richer way to describe their tournament — invitation text, schedule notes, sponsor info, regulations — that public visitors actually see.

This adds a per-locale rich-text description field with two ways to populate it:

1. **Upload** a .docx / .odt / .pdf / .rtf — converted server-side to HTML, sanitized, and **pre-fills** the WYSIWYG editor. The arbiter reviews and edits before saving (so conversion fidelity isn't critical).
2. **WYSIWYG editor** with paste-from-Word support — the canonical entry path; the only thing actually persisted.

Storage is a single column per locale (HTML text in Postgres). No filesystem, no S3, no CDN — clean single-source-of-truth design. Images are stripped in v1.

## Decisions locked (from clarifying round)

- **Schema**: new `descriptionDe Text?` and `descriptionEn Text?` columns. Existing `remarks` field is **unchanged** (continues to serve quick internal/callout notes).
- **Upload formats**: .docx, .odt, .pdf, .rtf. Legacy .doc rejected with a "save as .docx" message. .pdf yields plain-text-wrapped paragraphs only (formatting is lost — documented in the upload UI).
- **Localization**: per-locale tabs (DE / EN). Public page renders the body matching the visitor's locale, falling back to the other if empty.
- **Images**: stripped on conversion AND on paste AND by the sanitizer. Text-only v1.
- **Upload UX**: upload is a *pre-fill*, not a *commit* — the arbiter must review/edit and click Save like any other form change. No special "uploaded file" stored anywhere.
- **All 7 tournament types** (SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM, plus team/individual variants): description is on `Tournament`, applies uniformly. No type-specific behavior.

## Dependencies to add

| Package | Purpose | Notes |
|---|---|---|
| `mammoth` | .docx → semantic HTML | gold standard, preserves headings/lists/bold |
| `odf-kit` | .odt → HTML | zero-dep, dedicated ODT parser |
| `pdf-parse` | .pdf → text | lightweight; we wrap output in `<p>` |
| `@iarna/rtf-to-html` | .rtf → HTML | pure JS, no deps |
| `sanitize-html` | server-side allowlist | strict policy, applied on convert AND on save |
| `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/pm` | WYSIWYG editor | React-native, paste-from-Word handles cleanly |

No client-side DOMPurify needed — output is sanitized at write time, so render is `dangerouslySetInnerHTML` of trusted HTML.

## Schema change

`prisma/schema.prisma`, in the `Tournament` model, alongside `remarks`:

```prisma
descriptionDe String? @db.Text
descriptionEn String? @db.Text
```

Migration name: `add_tournament_description_locales`.

**Production-DB impact**: additive nullable columns on `Tournament`. Postgres adds nullable columns as a metadata-only change (no table rewrite, no row backfill), so the migration is instantaneous and safe under load. No data loss, no downtime, no rollback risk beyond `DROP COLUMN` if needed. `remarks` is untouched.

## Files to create

```
src/lib/description/
  sanitize.ts             # sanitize-html allowlist + helper
  convert.ts              # extension/mime → converter dispatcher
  converters/
    docx.ts               # mammoth wrapper (strip images via convertImage = noop)
    odt.ts                # odf-kit wrapper
    pdf.ts                # pdf-parse + paragraph-wrap
    rtf.ts                # @iarna/rtf-to-html wrapper
  __tests__/
    sanitize.test.ts      # XSS payloads, image stripping, allowed-tag matrix
    convert.test.ts       # one fixture per format
  __fixtures__/
    sample.docx           # real-world fixtures (per memory: not hand-crafted)
    sample.odt
    sample.pdf
    sample.rtf

src/components/tournament/
  description-editor.tsx   # Tiptap instance + toolbar
  description-upload.tsx   # file picker + locale selector → fetch → load into editor
  description-tab.tsx      # owns the DE/EN sub-tabs and wires editor+upload

src/app/api/tournaments/[id]/description/upload/
  route.ts                 # POST FormData (file, locale) → { html } (does NOT persist)

e2e/tests/ui/
  tournament-description.spec.ts   # upload + edit + save + public render
```

## Files to modify

- `prisma/schema.prisma` — add the two columns.
- `src/lib/validations/tournament.ts` (or wherever the tournament Zod schema lives — to be confirmed at impl) — add `descriptionDe`, `descriptionEn` fields, each `z.string().max(2_000_000).optional().nullable()` (2 MB cap on sanitized HTML).
- `src/components/tournament/tournament-form.tsx` — register a new **"Description"** tab between *General* and *Other* (tabs structure at lines 116–128); render `<DescriptionTab />` inside it. Wire form values via the existing `react-hook-form` instance.
- `src/app/api/tournaments/[id]/route.ts` — on PATCH, sanitize incoming `descriptionDe`/`descriptionEn` (defense in depth) and reject if over 2 MB after sanitization. Reuse existing `requireTournamentAccess()`.
- `src/app/public/tournaments/[slugOrId]/page.tsx` — add a "Description" section above or below `TournamentInfo`. Pick body by visitor locale (`getLocale()` from next-intl), fallback to the other if empty, render via `dangerouslySetInnerHTML`. Section is hidden entirely if both are empty.
- `messages/de.json` and `messages/en.json` — strings: tab title, upload button, format help, locale switcher labels, oversize/unsupported errors, "Description not yet provided" empty-state.

## Sanitization policy (single source of truth: `src/lib/description/sanitize.ts`)

Allowed tags: `h2`, `h3`, `h4`, `p`, `ul`, `ol`, `li`, `strong`, `em`, `u`, `s`, `a`, `blockquote`, `pre`, `code`, `br`, `hr`, `table`, `thead`, `tbody`, `tr`, `th`, `td`.

Allowed attributes: `a[href,target,rel]` (force `rel=noopener noreferrer`, only `http`/`https`/`mailto` schemes), `th[colspan,rowspan]`, `td[colspan,rowspan]`. **No** `style`, `class`, `id`, `on*`, `src`, `data-*`. **No** `<img>`, `<script>`, `<iframe>`, `<style>`, `<link>`, `<form>`, `<object>`, `<embed>`.

Sanitization runs:

1. After every conversion (server-side, before returning HTML to the editor).
2. On every PATCH save (defense in depth — guards against client tampering).

## Conversion dispatcher (`src/lib/description/convert.ts`)

Single entry: `convert(buffer: Buffer, ext: string): Promise<string>` → sanitized HTML.

- Detect format by extension first, fall back to magic-bytes (`.docx`/`.odt` are zip-based; PDF starts `%PDF-`; RTF starts `{\\rtf1`). Refuse anything else with a typed error.
- `.docx` via mammoth with `convertImage: () => []` (drops images at the source).
- `.odt` via odf-kit; post-strip `<img>` defensively.
- `.pdf` via pdf-parse; split on double-newlines into `<p>`, escape HTML.
- `.rtf` via @iarna/rtf-to-html; post-strip `<img>`.
- Pipe everything through `sanitize()`; enforce 2 MB output cap (truncate + warn).

## Upload API (`/api/tournaments/[id]/description/upload`)

- POST FormData with `file` and `locale` (`de`|`en`).
- Auth: `requireTournamentAccess(id)`.
- Limits: 10 MB raw upload (Next.js route-config), reject if exceeded.
- Returns `{ html: string }` — sanitized, ready to load into Tiptap. **Does not write to the DB.** Persistence happens via the normal tournament PATCH when the arbiter clicks Save.
- Error responses: `{ error, code }` with codes `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE`, `CONVERSION_FAILED`, `OUTPUT_TOO_LARGE`.

## Editor + upload UX

`description-tab.tsx` renders a sub-tab strip (DE / EN) with a Tiptap editor underneath. Each sub-tab has:

- A **toolbar**: Bold, Italic, Underline, Strike, H2/H3, Lists (ordered/unordered), Link, Blockquote, Code, Clear formatting, Undo/Redo. (No image button — images are unsupported.)
- A **"Datei hochladen / Upload"** button that opens a file picker (accept: `.docx,.odt,.pdf,.rtf`), POSTs to the upload API, and **replaces** the editor content with the returned HTML on success. A confirm dialog appears if the editor isn't empty: "Replace existing content?" Sonner toast on success ("Imported — please review before saving"). Errors map to translated strings.
- Tiptap is configured with `editor.setContent(html)` for upload load, `editor.getHTML()` on form submit. Paste handler uses Tiptap's default (which already strips Word styles via ProseMirror's transformPasted).

## Public page rendering

In `src/app/public/tournaments/[slugOrId]/page.tsx`:

```tsx
const locale = await getLocale();
const body =
  (locale === "de" ? tournament.descriptionDe : tournament.descriptionEn) ||
  (locale === "de" ? tournament.descriptionEn : tournament.descriptionDe);
```

If `body` is non-empty, render a `<section>` with class `prose prose-sm max-w-none` (Tailwind Typography) and `dangerouslySetInnerHTML={{ __html: body }}`. Position: directly under the tournament header, above `TournamentInfo`. The existing `remarks` rendering at lines 178–192 is **unchanged**.

## i18n strings (DE / EN)

Add under a new `tournament.description` namespace: `tabTitle`, `uploadButton`, `uploadHelp`, `replaceConfirm`, `errors.unsupported`, `errors.tooLarge`, `errors.conversion`, `errors.outputTooLarge`, `localeDe`, `localeEn`, `notProvided`, `imagesStripped` (info note).

## Tests (TDD per memory)

**Unit (Vitest)**

- `sanitize.test.ts`: XSS payloads (`<script>`, `<img onerror>`, `javascript:` URLs, `<iframe>`, malformed nesting), `<img>` stripping, schema-restricted hrefs, attribute allowlist, oversize truncation.
- `convert.test.ts`: one assertion per format using real fixtures committed under `__fixtures__/` (created via LibreOffice headless export, per memory feedback "real-world fixtures for file-format I/O"). Assert headings and lists survive for .docx/.odt/.rtf; assert .pdf yields paragraph-wrapped text; assert images are absent in all four.

**API (Vitest + supertest-style or fetch against a test handler)**

- Upload: 200 returns sanitized HTML; 413 on oversize; 415 on unsupported; 401 without auth; 403 if not the tournament owner.
- PATCH `tournaments/[id]`: stores DE/EN bodies, sanitizes on write, rejects oversize.

**E2E (Playwright, under `e2e/tests/ui/` per memory)**

- Arbiter logs in, navigates to tournament edit, opens Description tab, uploads a .docx → editor pre-fills → edits one paragraph → Save → opens public page → sees rendered HTML in DE.
- Switches browser locale to EN → fallback shows the DE body when EN is empty.
- After both locales filled, EN is shown for EN visitors, DE for DE visitors.
- Paste-from-Word: simulate clipboard with styled HTML → assert styles stripped, semantics retained.

## UI/UX QA matrix (per memory feedback)

Explicit matrix to run before declaring done:

- **Roles**: ADMIN, ARBITER (owner), ARBITER (non-owner: must 403 the upload + PATCH), VIEWER (read-only on public page).
- **Pages**: tournament edit (Description tab), public tournament page.
- **Viewports**: 360 (mobile), 768 (tablet), 1280 (desktop).
- **Locales**: DE, EN — both for the editor UI and the public render's fallback logic.
- **Empty states**: no body in either locale → public section hidden; one locale empty → fallback path verified.
- **A11y**: axe sweep on edit page (toolbar buttons must have accessible names) and public page; keyboard-only navigation through toolbar; `prose` heading levels start at h2 to keep the page outline correct.
- **Sceptical heuristic sweep**: huge paste (>2 MB), paste from Google Docs, paste from a webpage, upload mid-edit (confirm dialog), upload-then-cancel-without-save, change locale tab mid-edit (no data loss), browser back-button after save.

## Verification end-to-end

```bash
docker compose up -d                                # ensure Postgres is up
npx prisma migrate dev --name add_tournament_description_locales
npx prisma generate
npm install                                          # picks up new deps
npm run lint
npm test -- src/lib/description                      # unit
npm run test:e2e:ui -- tournament-description        # E2E
npm run dev                                          # manual sweep through QA matrix
```

Manual sweep: log in as arbiter, edit a tournament, open Description tab, upload each of the four formats in turn (fixtures from `__fixtures__/` are fine), edit, save, view as anonymous visitor in both DE and EN.

## Out of scope (v1)

- Image upload / inline images of any kind (stripped — documented in the upload help text).
- Legacy `.doc` binary format (rejected with friendly message).
- Description versioning / edit history.
- Side-by-side preview of the public render inside the editor (the `prose` class on the editor itself approximates it).
- Auto-translation between DE and EN.
- Migration of existing `remarks` content into description (keep them separate per locked decision).
