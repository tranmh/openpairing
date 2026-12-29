import { describe, it, expect } from "vitest";
import { prizeConfigSchema, prizeConfigListSchema } from "../prize";
import { trfImportSchema, TRF_MAX_FILE_BYTES } from "../trf-import";
import { swtImportSchema, SWT_MAX_FILE_BYTES } from "../swt-import";
import { forbiddenPairsPutSchema } from "../forbidden-pair";
import {
  batchPairingMutationSchema,
  pairingUpdateSchema,
  exclusionPutSchema,
} from "../pairing";
import { createReportLayoutSchema, updateReportLayoutSchema } from "../report-layout";
import {
  fideImportSchema,
  columnMappingSchema,
  searchSchema,
  updateRatingsSchema,
} from "../rating-list";
import {
  updateResultsSchema,
  updateTeamResultsSchema,
  updateBoardPlayersSchema,
} from "../round";
import { teamFormSchema, teamDefaults, memberAssignmentSchema } from "../team";
import { backupSchema } from "../backup";

// First direct tests for the previously-untested small schemas. Boundary
// pins (H1) plus value pins for defaults (H4 mutation survivors).

describe("prizeConfigSchema", () => {
  it("pins place bounds 1..100 (int)", () => {
    expect(prizeConfigSchema.safeParse({ place: 1, amount: 100 }).success).toBe(true);
    expect(prizeConfigSchema.safeParse({ place: 100, amount: 0 }).success).toBe(true);
    expect(prizeConfigSchema.safeParse({ place: 0, amount: 100 }).success).toBe(false);
    expect(prizeConfigSchema.safeParse({ place: 101, amount: 100 }).success).toBe(false);
    expect(prizeConfigSchema.safeParse({ place: 1.5, amount: 100 }).success).toBe(false);
  });

  it("allows zero and fractional amounts, rejects negatives", () => {
    expect(prizeConfigSchema.safeParse({ place: 1, amount: 0 }).success).toBe(true);
    expect(prizeConfigSchema.safeParse({ place: 1, amount: 99.99 }).success).toBe(true);
    expect(prizeConfigSchema.safeParse({ place: 1, amount: -0.01 }).success).toBe(false);
  });

  it("prizeConfigListSchema accepts an empty list (clear all)", () => {
    expect(prizeConfigListSchema.parse({ prizes: [] }).prizes).toEqual([]);
  });
});

describe("trfImportSchema", () => {
  it("pins defaults: unrated import, no overrides", () => {
    expect(trfImportSchema.parse({})).toEqual({ ratedFide: false, ratedNational: false });
  });

  it("typeOverride allows only SWISS and ROUND_ROBIN (import mode A)", () => {
    expect(trfImportSchema.parse({ typeOverride: "SWISS" }).typeOverride).toBe("SWISS");
    expect(trfImportSchema.parse({ typeOverride: "ROUND_ROBIN" }).typeOverride).toBe("ROUND_ROBIN");
    expect(trfImportSchema.safeParse({ typeOverride: "KNOCKOUT" }).success).toBe(false);
    expect(trfImportSchema.safeParse({ typeOverride: "SWISS_TEAM" }).success).toBe(false);
  });

  it("pins the 1 MiB file cap constant", () => {
    expect(TRF_MAX_FILE_BYTES).toBe(1_048_576);
  });
});

describe("swtImportSchema", () => {
  it("pins defaults: unrated import, no overrides (same as TRF)", () => {
    expect(swtImportSchema.parse({})).toEqual({ ratedFide: false, ratedNational: false });
  });

  it("typeOverride allows only SWISS and ROUND_ROBIN", () => {
    expect(swtImportSchema.parse({ typeOverride: "SWISS" }).typeOverride).toBe("SWISS");
    expect(swtImportSchema.parse({ typeOverride: "ROUND_ROBIN" }).typeOverride).toBe("ROUND_ROBIN");
    expect(swtImportSchema.safeParse({ typeOverride: "WAM" }).success).toBe(false);
    expect(swtImportSchema.safeParse({ typeOverride: "KNOCKOUT" }).success).toBe(false);
  });

  it("pins the 2 MiB file cap constant (2000 players fit, see the constant's comment)", () => {
    expect(SWT_MAX_FILE_BYTES).toBe(2_097_152);
  });
});

describe("forbiddenPairsPutSchema", () => {
  it("accepts distinct players and an empty list", () => {
    expect(
      forbiddenPairsPutSchema.safeParse({ pairs: [{ player1Id: "a", player2Id: "b" }] }).success,
    ).toBe(true);
    expect(forbiddenPairsPutSchema.safeParse({ pairs: [] }).success).toBe(true);
  });

  it("rejects a self-pair (refinement) and empty ids", () => {
    const self = forbiddenPairsPutSchema.safeParse({
      pairs: [{ player1Id: "a", player2Id: "a" }],
    });
    expect(self.success).toBe(false);
    expect(self.error!.issues[0]?.message).toBe("Players must be different");
    expect(
      forbiddenPairsPutSchema.safeParse({ pairs: [{ player1Id: "", player2Id: "b" }] }).success,
    ).toBe(false);
  });
});

describe("pairing schemas", () => {
  it("batchPairingMutationSchema defaults all three arrays to empty", () => {
    expect(batchPairingMutationSchema.parse({})).toEqual({
      updates: [],
      deletions: [],
      additions: [],
    });
  });

  it("pairingUpdateSchema: blackPlayerId nullable (bye) but NOT omittable", () => {
    const bye = pairingUpdateSchema.safeParse({
      pairingId: "p1",
      whitePlayerId: "w1",
      blackPlayerId: null,
      boardNumber: 1,
    });
    expect(bye.success).toBe(true);
    expect(bye.data!.blackPlayerId).toBeNull();
    // nullable ≠ optional: omitting the key must fail
    expect(
      pairingUpdateSchema.safeParse({ pairingId: "p1", whitePlayerId: "w1", boardNumber: 1 })
        .success,
    ).toBe(false);
  });

  it("boardNumber must be a positive integer", () => {
    const base = { pairingId: "p1", whitePlayerId: "w1", blackPlayerId: "b1" };
    expect(pairingUpdateSchema.safeParse({ ...base, boardNumber: 0 }).success).toBe(false);
    expect(pairingUpdateSchema.safeParse({ ...base, boardNumber: -1 }).success).toBe(false);
    expect(pairingUpdateSchema.safeParse({ ...base, boardNumber: 1.5 }).success).toBe(false);
  });

  it("exclusionPutSchema accepts empty list, rejects empty ids", () => {
    expect(exclusionPutSchema.parse({ playerIds: [] }).playerIds).toEqual([]);
    expect(exclusionPutSchema.safeParse({ playerIds: [""] }).success).toBe(false);
  });
});

describe("report-layout schemas", () => {
  const column = { key: "rank", label: "Rank", visible: true };

  it("pins create defaults: fontSize 12, sans-serif, 40 lines, not default", () => {
    const parsed = createReportLayoutSchema.parse({
      name: "Standings A4",
      reportType: "standings",
      columns: [column],
    });
    expect(parsed.fontSize).toBe(12);
    expect(parsed.fontFamily).toBe("sans-serif");
    expect(parsed.linesPerPage).toBe(40);
    expect(parsed.isDefault).toBe(false);
  });

  it("pins fontSize 6..36 and linesPerPage 10..200 boundaries", () => {
    const base = { name: "L", reportType: "standings", columns: [column] };
    expect(createReportLayoutSchema.safeParse({ ...base, fontSize: 6 }).success).toBe(true);
    expect(createReportLayoutSchema.safeParse({ ...base, fontSize: 5 }).success).toBe(false);
    expect(createReportLayoutSchema.safeParse({ ...base, fontSize: 36 }).success).toBe(true);
    expect(createReportLayoutSchema.safeParse({ ...base, fontSize: 37 }).success).toBe(false);
    expect(createReportLayoutSchema.safeParse({ ...base, linesPerPage: 10 }).success).toBe(true);
    expect(createReportLayoutSchema.safeParse({ ...base, linesPerPage: 9 }).success).toBe(false);
    expect(createReportLayoutSchema.safeParse({ ...base, linesPerPage: 200 }).success).toBe(true);
    expect(createReportLayoutSchema.safeParse({ ...base, linesPerPage: 201 }).success).toBe(false);
  });

  it("requires at least one column and a 1..100-char name", () => {
    const base = { name: "L", reportType: "standings" };
    expect(createReportLayoutSchema.safeParse({ ...base, columns: [] }).success).toBe(false);
    expect(
      createReportLayoutSchema.safeParse({ ...base, name: "x".repeat(101), columns: [column] })
        .success,
    ).toBe(false);
    expect(
      createReportLayoutSchema.safeParse({ ...base, name: "x".repeat(100), columns: [column] })
        .success,
    ).toBe(true);
  });

  it("updateReportLayoutSchema: everything optional, empty patch valid, no silent defaults", () => {
    const parsed = updateReportLayoutSchema.parse({});
    expect(parsed).toEqual({});
    // update must NOT re-apply create defaults (would clobber stored values)
    expect(parsed.fontSize).toBeUndefined();
    expect(parsed.linesPerPage).toBeUndefined();
    expect(updateReportLayoutSchema.safeParse({ columns: [] }).success).toBe(false);
  });
});

describe("rating-list schemas", () => {
  it("fideImportSchema accepts only the three FIDE types", () => {
    for (const type of ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"]) {
      expect(fideImportSchema.parse({ type }).type).toBe(type);
    }
    expect(fideImportSchema.safeParse({ type: "DWZ" }).success).toBe(false);
    expect(fideImportSchema.safeParse({ type: "NATIONAL" }).success).toBe(false);
  });

  it("columnMappingSchema maps arbitrary headers to known targets only", () => {
    expect(
      columnMappingSchema.parse({ Name: "name", DWZ: "rating", Egal: "skip" }),
    ).toEqual({ Name: "name", DWZ: "rating", Egal: "skip" });
    expect(columnMappingSchema.safeParse({ Name: "fullName" }).success).toBe(false);
    expect(columnMappingSchema.parse({})).toEqual({});
  });

  it("searchSchema requires a non-empty q; type optional from the 5-type set", () => {
    expect(searchSchema.parse({ q: "Mü" }).q).toBe("Mü");
    expect(searchSchema.safeParse({ q: "" }).success).toBe(false);
    expect(searchSchema.safeParse({}).success).toBe(false);
    expect(searchSchema.parse({ q: "x", type: "NATIONAL" }).type).toBe("NATIONAL");
    expect(searchSchema.safeParse({ q: "x", type: "OTHER" }).success).toBe(false);
  });

  it("updateRatingsSchema requires a non-empty ratingListId", () => {
    expect(updateRatingsSchema.safeParse({ ratingListId: "" }).success).toBe(false);
    expect(updateRatingsSchema.parse({ ratingListId: "rl1" }).ratingListId).toBe("rl1");
  });
});

describe("round result schemas", () => {
  const RESULTS = [
    "WHITE_WIN",
    "BLACK_WIN",
    "DRAW",
    "WHITE_WIN_FORFEIT",
    "BLACK_WIN_FORFEIT",
    "DOUBLE_FORFEIT",
    "DRAW_FORFEIT",
    "NOT_PLAYED",
  ] as const;

  it("updateResultsSchema accepts all eight arbiter-enterable results", () => {
    const parsed = updateResultsSchema.parse({
      results: RESULTS.map((result, i) => ({ pairingId: `p${i}`, result })),
    });
    expect(parsed.results.map((r) => r.result)).toEqual([...RESULTS]);
  });

  it("updateTeamResultsSchema accepts all eight arbiter-enterable board results", () => {
    const parsed = updateTeamResultsSchema.parse({
      boardResults: RESULTS.map((result, i) => ({ boardPairingId: `b${i}`, result })),
    });
    expect(parsed.boardResults.map((r) => r.result)).toEqual([...RESULTS]);
  });

  it("rejects bye results — byes are pairing-level, not result-level", () => {
    for (const result of ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"]) {
      expect(
        updateResultsSchema.safeParse({ results: [{ pairingId: "p1", result }] }).success,
      ).toBe(false);
    }
  });

  it("requires at least one result / board result / board update", () => {
    expect(updateResultsSchema.safeParse({ results: [] }).success).toBe(false);
    expect(updateTeamResultsSchema.safeParse({ boardResults: [] }).success).toBe(false);
    expect(updateBoardPlayersSchema.safeParse({ boardPlayerUpdates: [] }).success).toBe(false);
  });

  it("updateBoardPlayersSchema requires BOTH player ids (no null board side)", () => {
    expect(
      updateBoardPlayersSchema.safeParse({
        boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "w", blackPlayerId: "b" }],
      }).success,
    ).toBe(true);
    expect(
      updateBoardPlayersSchema.safeParse({
        boardPlayerUpdates: [{ boardPairingId: "bp1", whitePlayerId: "w", blackPlayerId: null }],
      }).success,
    ).toBe(false);
  });
});

describe("team schemas", () => {
  it("teamFormSchema pins name 1..200 and shortName ≤50", () => {
    expect(teamFormSchema.safeParse({ name: "" }).success).toBe(false);
    expect(teamFormSchema.safeParse({ name: "x".repeat(200) }).success).toBe(true);
    expect(teamFormSchema.safeParse({ name: "x".repeat(201) }).success).toBe(false);
    expect(teamFormSchema.safeParse({ name: "A", shortName: "x".repeat(50) }).success).toBe(true);
    expect(teamFormSchema.safeParse({ name: "A", shortName: "x".repeat(51) }).success).toBe(false);
    expect(teamDefaults).toEqual({ name: "" });
  });

  it("memberAssignmentSchema: boardNumber ≥1 int, playerId non-empty, empty list ok", () => {
    expect(
      memberAssignmentSchema.safeParse({ members: [{ playerId: "p1", boardNumber: 1 }] }).success,
    ).toBe(true);
    expect(memberAssignmentSchema.parse({ members: [] }).members).toEqual([]);
    expect(
      memberAssignmentSchema.safeParse({ members: [{ playerId: "p1", boardNumber: 0 }] }).success,
    ).toBe(false);
    expect(
      memberAssignmentSchema.safeParse({ members: [{ playerId: "", boardNumber: 1 }] }).success,
    ).toBe(false);
  });
});

describe("backupSchema type/field coverage", () => {
  const base = {
    version: "1.0",
    exportedAt: "2026-04-05T10:00:00.000Z",
    tournament: {
      name: "T",
      type: "SWISS",
      status: "SETUP",
      timeControlType: "STANDARD",
      rounds: 7,
      ratedFide: false,
      ratedNational: false,
      pointsForBye: 1,
    },
    players: [],
  };

  it("accepts every one of the seven tournament types", () => {
    for (const type of [
      "SWISS",
      "ROUND_ROBIN",
      "WAM",
      "KNOCKOUT",
      "SWISS_TEAM",
      "RR_TEAM",
      "KNOCKOUT_TEAM",
    ]) {
      const parsed = backupSchema.safeParse({
        ...base,
        tournament: { ...base.tournament, type },
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("KO/chess960 tournament fields: optional AND nullable (pre-KO backups)", () => {
    // omitted entirely
    expect(backupSchema.safeParse(base).success).toBe(true);
    // explicit nulls (DB dump of a non-KO tournament)
    expect(
      backupSchema.safeParse({
        ...base,
        tournament: {
          ...base.tournament,
          koBracketFormat: null,
          koGrandFinalMode: null,
          koTiebreakPolicy: null,
          chess960: null,
          chess960Mode: null,
          chess960Sp: null,
        },
      }).success,
    ).toBe(true);
    // populated
    expect(
      backupSchema.safeParse({
        ...base,
        tournament: {
          ...base.tournament,
          type: "KNOCKOUT",
          koBracketFormat: "DOUBLE_ELIMINATION",
          koGrandFinalMode: "BRACKET_RESET",
          koTiebreakPolicy: "FIDE_FULL",
        },
      }).success,
    ).toBe(true);
    // junk enum values still rejected
    expect(
      backupSchema.safeParse({
        ...base,
        tournament: { ...base.tournament, koBracketFormat: "TRIPLE_ELIMINATION" },
      }).success,
    ).toBe(false);
  });

  it("round KO fields accept all five bracket types and reject junk", () => {
    const round = (koBracketType: string) => ({
      ...base,
      rounds: [{ roundNumber: 1, status: "PENDING", pairings: [], koBracketType }],
    });
    for (const t of ["WINNER", "LOSER", "GRAND_FINAL", "GRAND_FINAL_RESET", "THIRD_PLACE"]) {
      expect(backupSchema.safeParse(round(t)).success).toBe(true);
    }
    expect(backupSchema.safeParse(round("QUALIFIER")).success).toBe(false);
  });
});
