import { describe, it, expect } from "vitest";
import { backupSchema } from "../backup";
import { GameResult } from "@/generated/prisma/enums";

/**
 * RISK-023 documentation: backupSchema validates pairing `result` as a bare
 * z.string(), but the import route (POST /api/tournaments/import — a
 * user-uploaded JSON file) and the restore route both cast
 * `p.result as GameResult` into pairing.create against a Postgres enum
 * column. A result outside the enum reaches Prisma and throws a
 * PrismaClientValidationError (verified against the generated client): a 500
 * with the whole restore transaction rolled back, instead of a 400 naming the
 * bad field.
 *
 * Tightening to z.enum(GameResult) is the obvious fix, BUT the existing
 * db-mocked import tests (src/app/api/tournaments/import/__tests__/
 * field-fidelity.test.ts) build backups with result "1-0" — a value that
 * would 500 against the real client — so they codify the loose contract
 * (H3: existing test codifying wrong behavior). Fixing requires re-deriving
 * those fixtures (out of scope for the validations batch) and deciding
 * whether any historical backup version ever serialized non-enum results.
 *
 * Fixed: backupSchema validates `result` (pairings and team boards),
 * `tiebreakType` and the category `type` against their Prisma enums; the
 * "1-0" fixtures of the import and stored-backup route tests now use real
 * enum values.
 */

function makeBackup(result: string) {
  return {
    version: "1.0",
    exportedAt: "2026-04-05T10:00:00.000Z",
    tournament: {
      name: "Test Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      timeControlType: "STANDARD",
      rounds: 7,
      ratedFide: false,
      ratedNational: true,
      pointsForBye: 1,
    },
    players: [
      { startingRank: 1, name: "Alice" },
      { startingRank: 2, name: "Bob" },
    ],
    rounds: [
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result },
        ],
      },
    ],
  };
}

describe("backupSchema pairing result vs GameResult enum (RISK-023)", () => {
  it(
    "rejects a result outside the GameResult enum (a 400 naming the field, not a 500 at restore)",
    () => {
      expect(backupSchema.safeParse(makeBackup("GARBAGE")).success).toBe(false);
    },
  );

  it(
    "rejects TRF-style result glyphs like \"1-0\" (a 400 naming the field, not a 500 at restore)",
    () => {
      expect(backupSchema.safeParse(makeBackup("1-0")).success).toBe(false);
    },
  );

  // Guards any future fix must keep green: every value backup.ts can actually
  // write (the non-nullable Pairing.result enum) round-trips through the
  // schema unchanged.
  it("accepts every GameResult enum value (what backup.ts actually writes)", () => {
    const all = Object.values(GameResult);
    expect(all).toContain("NOT_PLAYED"); // guard: enum populated, default value present
    for (const value of all) {
      const parsed = backupSchema.safeParse(makeBackup(value));
      expect(parsed.success).toBe(true);
      expect(
        (parsed.data!.rounds![0].pairings[0] as { result: string }).result,
      ).toBe(value);
    }
  });
});
