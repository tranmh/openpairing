# Plan: Add JaVaFo as Alternative Swiss Pairing Engine

## Context

Currently only bbpPairings is supported as the Swiss pairing engine. JaVaFo is the FIDE-endorsed Java-based pairing engine available at `~/work/openpairing/tools/javafo.jar`. Both engines use TRF format for input/output and produce identical `-p` output format:

```
<number of boards>
<white_startno> <black_startno>
...
```

Key compatibility finding: Our `@echecs/trf` `stringify()` output does **not** include the header codes that JaVaFo rejects (062, 072, 082, 092, 102, 112). The existing TRF writer should work as-is with JaVaFo.

The only difference in invocation:
- bbpPairings: `./bin/bbpPairings --dutch input.trf -p output.trf`
- JaVaFo: `java -jar ./bin/javafo.jar input.trf -p output.trf`

## Implementation Plan

### Step 1: Database — add `pairingEngine` field to Tournament

**File: `prisma/schema.prisma`**

Add a new enum and field:
```prisma
enum PairingEngine {
  BBP_PAIRINGS
  JAVAFO
}

model Tournament {
  ...
  pairingEngine  PairingEngine @default(BBP_PAIRINGS)
  ...
}
```

Run `npx prisma migrate dev --name add-pairing-engine`.

### Step 2: Validation & form defaults

**File: `src/lib/validations/tournament.ts`**

Add to Zod schema:
```ts
pairingEngine: z.enum(["BBP_PAIRINGS", "JAVAFO"]).optional(),
```

Add to defaults:
```ts
pairingEngine: "BBP_PAIRINGS",
```

### Step 3: UI — add engine selector to tournament form

**File: `src/components/tournament/tournament-form.tsx`**

Add a `Select` dropdown in the "Pairing Controls" section (only visible for Swiss types), following the same pattern as the Acceleration and Initial Color selectors:

```tsx
<div className="space-y-2">
  <Label>Pairing Engine</Label>
  <Select
    value={watch("pairingEngine") ?? "BBP_PAIRINGS"}
    onValueChange={(v) => setValue("pairingEngine", v as "BBP_PAIRINGS" | "JAVAFO")}
  >
    <SelectTrigger>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="BBP_PAIRINGS">bbpPairings (Dutch)</SelectItem>
      <SelectItem value="JAVAFO">JaVaFo (FIDE)</SelectItem>
    </SelectContent>
  </Select>
</div>
```

### Step 4: Copy JaVaFo JAR and create install script

- Copy `~/work/openpairing/tools/javafo.jar` to `bin/javafo.jar`
- Create `scripts/install-javafo.mjs` — simpler than `install-bbp.mjs` since JAR is cross-platform (no per-OS/arch downloads). Downloads from a URL or copies from a local path.
- Add `npm run install-javafo` script to `package.json`
- Note: Unlike bbpPairings (platform-specific native binary), the JAR runs anywhere with Java 8+

### Step 5: Extract shared output parser

**File: `src/lib/pairing/output-parser.ts`** (new)

Extract `parsePairingOutput()` from `bbp-engine.ts` into a shared module since both engines produce identical output format. Both `bbp-engine.ts` and `javafo-engine.ts` will import from here.

### Step 6: Create `javafo-engine.ts`

**File: `src/lib/pairing/javafo-engine.ts`** (new)

Create `JaVaFoEngine implements PairingEngine` modeled on `bbp-engine.ts`:
- `getJarPath()`: Check `JAVAFO_PATH` env var, fallback to `bin/javafo.jar` (single cross-platform JAR, no `.exe` distinction needed)
- `getJavaPath()`: Check `JAVA_PATH` env var, fallback to `"java"` (works on both Linux and Windows since Node resolves it via PATH)
- **Java precondition check**: Before first run, verify Java exists by calling `execFile("java", ["-version"])`. Clear error message: "JaVaFo requires Java Runtime Environment — install Java 8+ and ensure `java` is on your PATH"
- **JAR precondition check**: Verify JAR exists via `access()`. Clear error: "javafo.jar not found — run `npm run install-javafo`"
- `runJaVaFo()`: Execute `java -jar <jar> <input> -p <output>` with 60s timeout
- `generatePairings()`: Same flow — write TRF, run engine, parse output via shared `parsePairingOutput()`
- `generatePairingsWithTrf()`: Same team tournament variant

**Cross-platform notes:**
- `javafo.jar` is platform-independent (unlike bbpPairings which needs per-platform binaries)
- `execFile("java", [...])` works on both Linux and Windows — Node resolves `java` via PATH
- Temp file paths use `tmpdir()` + `join()` which are already cross-platform (same as bbp-engine)

### Step 7: Add `generatePairingsWithTrf` to PairingEngine interface

**File: `src/lib/pairing/types.ts`**

```ts
export interface PairingEngine {
  generatePairings(input: PairingInput): Promise<PairingOutput>;
  generatePairingsWithTrf?(input: PairingInput, cumulativeScores: Map<string, number>): Promise<PairingOutput>;
}
```

Implement in both engines.

### Step 8: Update engine factory

**File: `src/lib/pairing/engine.ts`**

```ts
export function getPairingEngine(type?: "BBP_PAIRINGS" | "JAVAFO"): PairingEngine {
  switch (type) {
    case "JAVAFO":
      return new JaVaFoEngine();
    default:
      return new BbpPairingsEngine();
  }
}
```

### Step 9: Update API routes to use tournament's engine setting

**Files:**
- `src/app/api/tournaments/[id]/rounds/route.ts` — read `tournament.pairingEngine`, pass to `getPairingEngine(tournament.pairingEngine)`
- `src/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route.ts` — same
- For team tournaments: replace `new BbpPairingsEngine()` with `getPairingEngine(tournament.pairingEngine)` and use type guard for `generatePairingsWithTrf`

### Step 10: Tests — reuse swiss-simulation for JaVaFo

**File: `src/lib/pairing/__tests__/swiss-simulation.test.ts`**

Refactor to run the same simulation suite against both engines:
- Extract `simulateTournament` to accept an engine instance parameter
- Add a parallel `describe` block for JaVaFo using `JaVaFoEngine`
- Same configs, same validation (no rematches, bye fairness, score totals)
- Skip JaVaFo tests if `java` not available or JAR not found

### Critical files to modify

| File | Change |
|------|--------|
| `prisma/schema.prisma` | Add `PairingEngine` enum + field |
| `src/lib/validations/tournament.ts` | Add `pairingEngine` to schema + defaults |
| `src/components/tournament/tournament-form.tsx` | Add engine selector dropdown |
| `src/lib/pairing/javafo-engine.ts` | **New** — JaVaFo engine implementation |
| `src/lib/pairing/output-parser.ts` | **New** — Extracted shared output parser |
| `src/lib/pairing/bbp-engine.ts` | Remove `parsePairingOutput`, import from shared |
| `src/lib/pairing/engine.ts` | Add engine type selection |
| `src/lib/pairing/types.ts` | Add `generatePairingsWithTrf` to interface |
| `src/lib/pairing/__tests__/swiss-simulation.test.ts` | Parameterize by engine |
| `src/app/api/tournaments/[id]/rounds/route.ts` | Use `getPairingEngine(tournament.pairingEngine)` |
| `src/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route.ts` | Same |
| `package.json` | Add `install-javafo` script |
| `scripts/install-javafo.mjs` | **New** — JAR install script |

## Verification

1. `cp ~/work/openpairing/tools/javafo.jar bin/javafo.jar`
2. `npx prisma migrate dev --name add-pairing-engine`
3. `npx vitest run src/lib/pairing/__tests__/swiss-simulation` — both engines pass all 90 standard configs
4. Existing bbpPairings tests still pass unchanged
5. UI: create a tournament, select "JaVaFo" engine, generate pairings — works
