import { describe, it, expect } from "vitest";
import { tiebreakConfigPutSchema } from "../tiebreak";
import { TiebreakType } from "@/generated/prisma/enums";

/**
 * BUG-007 exposing tests: `type` was a bare z.string(), but the PUT route
 * (src/app/api/tournaments/[id]/tiebreaks/route.ts) casts it as TiebreakType
 * into tiebreakConfig.createMany against a Postgres enum column. An unknown
 * string therefore reached Prisma and threw a PrismaClientValidationError
 * ("Invalid value for argument `tiebreakType`. Expected TiebreakType." —
 * verified against the generated client), turning a validation error into a
 * 500 (transaction rollback, no data loss). The schema now pins the type to
 * the Prisma enum, so drift is impossible by construction.
 */
describe("tiebreakConfigItemSchema.type (BUG-007)", () => {
  it("rejects a type outside the TiebreakType enum, on the type field", () => {
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: [{ type: "NOT_A_TIEBREAK", priority: 1 }],
    });
    expect(result.success).toBe(false);
    expect(result.error!.issues[0]?.path).toEqual(["tiebreaks", 0, "type"]);
  });

  it("rejects lowercase spellings of a valid type (enum is case-sensitive)", () => {
    expect(
      tiebreakConfigPutSchema.safeParse({ tiebreaks: [{ type: "buchholz", priority: 1 }] })
        .success,
    ).toBe(false);
  });

  it("accepts every TiebreakType enum value (individual + team)", () => {
    const all = Object.values(TiebreakType);
    expect(all.length).toBeGreaterThanOrEqual(29); // guard: enum is populated
    const result = tiebreakConfigPutSchema.safeParse({
      tiebreaks: all.map((type, i) => ({ type, priority: i + 1 })),
    });
    expect(result.success).toBe(true);
    expect(result.data!.tiebreaks.map((t) => t.type)).toEqual(all);
  });
});
