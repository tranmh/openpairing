# DWZ XML Export (DeWIS format for DSB)

## Context

The DSB (German Chess Federation) requires tournament results in a specific XML format ("dwz-auswertung") for DWZ rating evaluation via their DeWIS system. We currently support Excel and TRF exports but not DWZ XML. The openpairing project (`~/work/openpairing/backend/internal/reports/dwz.go`) has a reference implementation in Go that we'll port to TypeScript.

**Problem:** Portal64 provides `PKZ` (Personenkennziffer) and `DWZIndex` fields, but our Portal64 mapper currently discards them. These are required/useful for DWZ reporting.

## Plan

### Step 1: Add missing DSB fields to Player model

**File:** `prisma/schema.prisma`

Add two optional fields to `Player`:
- `pkz String?` — DSB Personenkennziffer (numeric ID for DWZ reporting)
- `dwzIndex Int?` — DWZ index (version/year indicator)

Run `npx prisma migrate dev --name add-dwz-fields`.

### Step 2: Update Portal64 mapper to store PKZ and DWZ index

**File:** `src/lib/portal64/mapper.ts`

Update `MappedPlayerBase` and `mapBase()` to include:
- `pkz: p.PKZ?.trim() || undefined`
- `dwzIndex: p.DWZIndex && p.DWZIndex > 0 ? p.DWZIndex : undefined`

**File:** `src/lib/validations/player.ts` — Add `pkz` and `dwzIndex` to the Zod schema and form defaults.

### Step 3: Create DWZ XML export builder

**New file:** `src/lib/export/dwz-export.ts`

Pure function `buildDwzExport(tournament, players, rounds) → string` that generates XML matching this structure (from openpairing reference):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<dwz-auswertung>
  <turnier>
    <name>...</name>
    <ort>...</ort>
    <beginn>YYYY-MM-DD</beginn>
    <ende>YYYY-MM-DD</ende>
    <runden>N</runden>
    <system>Swiss|Round Robin</system>
    <schiedsrichter>...</schiedsrichter>
    <bedenkzeit>...</bedenkzeit>
  </turnier>
  <teilnehmer>
    <spieler>
      <nr>1</nr>
      <pkz>12345678</pkz>
      <name>Lastname</name>
      <vorname>Firstname</vorname>
      <verein>C0101</verein>
      <dwz>1800</dwz>
      <dwz-index>2023</dwz-index>
      <fide-id>12345678</fide-id>
      <elo>2100</elo>
      <geburtsjahr>1990</geburtsjahr>
      <geschlecht>m</geschlecht>
      <punkte>6.5</punkte>
      <rang>1</rang>
      <runden>
        <runde>
          <nr>1</nr>
          <gegner>2</gegner>
          <farbe>w|s</farbe>
          <ergebnis>1|0|=|+|-</ergebnis>
        </runde>
      </runden>
    </spieler>
  </teilnehmer>
</dwz-auswertung>
```

**Key mappings from our data model:**
- `Player.pkz` → `<pkz>`
- `Player.name` (split "Last, First") → `<name>` + `<vorname>`
- `Player.nationalId` (e.g. "C0101-1014") → extract club prefix for `<verein>`
- `Player.ratingNational` → `<dwz>`
- `Player.dwzIndex` → `<dwz-index>`
- `Player.fideId` → `<fide-id>` (optional)
- `Player.ratingInternational` → `<elo>` (only if fideId present)
- `Player.birthDate` → `<geburtsjahr>` (year only)
- `Player.sex` → `<geschlecht>` (M→m, F→w, D→d — reverse of our Portal64 mapper)

**Result mapping** (GameResult → DWZ codes):
- `WHITE_WIN` / `BLACK_WIN` → `1` / `0` (for respective player)
- `DRAW` → `=`
- `WHITE_WIN_FORFEIT` / `BLACK_WIN_FORFEIT` → `+` / `-`
- `BYE` / `HALF_POINT_BYE` → `+` (opponent=0, no color)
- `ZERO_POINT_BYE` / `DOUBLE_FORFEIT` → `-`

**XML library:** Use `xmlbuilder2` (lightweight, well-maintained XML builder with fluent API). Install via `npm install xmlbuilder2`. Example usage:

```typescript
import { create } from "xmlbuilder2";

const doc = create({ version: "1.0", encoding: "UTF-8" })
  .ele("dwz-auswertung")
    .ele("turnier")
      .ele("name").txt(tournament.name).up()
      .ele("ort").txt(tournament.location).up()
    .up()
  .up();

return doc.end({ prettyPrint: true });
```

Handles XML escaping, encoding declaration, and pretty-printing automatically.

### Step 4: Create API route

**New file:** `src/app/api/tournaments/[id]/export/dwz/route.ts`

Follow TRF route pattern (`src/app/api/tournaments/[id]/export/trf/route.ts`):
- Auth check
- Fetch tournament with players (active only) + completed rounds with pairings
- Additionally select: `pkz`, `dwzIndex`, `ratingNational`, `nationalId`, `club`
- Restrict to individual tournaments (SWISS or ROUND_ROBIN, not team)
- Call `buildDwzExport()`
- Return `Content-Type: application/xml; charset=utf-8` with `.dwz.xml` filename

### Step 5: Add UI button

**File:** `src/app/(dashboard)/tournaments/[id]/page.tsx`

Add "Export DWZ" button next to existing "Export TRF", visible for individual tournaments (SWISS or ROUND_ROBIN):

```tsx
{(tournament.type === "SWISS" || tournament.type === "ROUND_ROBIN") && (
  <a href={`/api/tournaments/${tournament.id}/export/dwz`}>
    <Button variant="outline">Export DWZ</Button>
  </a>
)}
```

### Step 6: Tests

**New file:** `src/lib/export/__tests__/dwz-export.test.ts`

Follow TRF test pattern. Test cases:
- Basic XML structure with tournament metadata
- Player data with all fields (PKZ, DWZ, name splitting, club extraction)
- Round results with correct DWZ result codes (1, 0, =, +, -)
- Color codes (w for white, s for black)
- Bye/forfeit handling (opponent=0, no color)
- XML escaping of special characters in names
- Players without PKZ (field should be empty, not omitted)
- Optional FIDE fields (only include `<elo>` when `<fide-id>` is present)
- Score calculation accuracy

## Files to modify
- `prisma/schema.prisma` — Add `pkz`, `dwzIndex` fields
- `src/lib/portal64/mapper.ts` — Map PKZ and DWZIndex
- `src/lib/validations/player.ts` — Add new fields to schema

## Files to create
- `src/lib/export/dwz-export.ts` — Core XML builder
- `src/lib/export/__tests__/dwz-export.test.ts` — Tests
- `src/app/api/tournaments/[id]/export/dwz/route.ts` — API endpoint

## Files to update (minor)
- `src/app/(dashboard)/tournaments/[id]/page.tsx` — Add Export DWZ button

## Verification
1. `npx prisma migrate dev --name add-dwz-fields` — Migration succeeds
2. `npm test -- src/lib/export/__tests__/dwz-export.test.ts` — All tests pass
3. `npm run build` — No type errors
4. Manual: Create tournament with Portal64-imported players, generate rounds, download DWZ XML, verify structure matches DeWIS format
