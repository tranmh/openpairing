import { describe, expect, test } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  COPY_FIELD_TABLES,
  CopyReferenceError,
  PLAYER_FIELDS,
  ROUND_FIELDS,
  STAGE_FIELDS,
  copyRowData,
  type IdMaps,
  type IdSpace,
} from "../copy-fields";

function maps(entries: Partial<Record<IdSpace, [string, string][]>> = {}): IdMaps {
  const spaces: IdSpace[] = ["tournament", "player", "team", "subgroup", "stage", "stageGroup", "round", "teamPairing"];
  return Object.fromEntries(spaces.map((s) => [s, new Map(entries[s] ?? [])])) as unknown as IdMaps;
}

describe("test copy: the copy/blank table", () => {
  test.each(Object.entries(COPY_FIELD_TABLES))(
    "%s decides every scalar column (a new column must be decided first)",
    (model, table) => {
      const prismaFields = Object.keys(
        (Prisma as unknown as Record<string, Record<string, string>>)[`${model}ScalarFieldEnum`],
      ).sort();
      expect(Object.keys(table).sort()).toEqual(prismaFields);
    },
  );

  test("a player's personal and portal columns are blanked, never copied", () => {
    const blanked = Object.entries(PLAYER_FIELDS)
      .filter(([, p]) => p.kind === "blank")
      .map(([f]) => f)
      .sort();
    expect(blanked).toEqual(
      [
        "acceptedPrivacyVersion",
        "acceptedRulesVersion",
        "claimCode",
        "email",
        "firstPortalVisitAt",
        "photoConsent",
        "profileConsent",
        "publicRemark",
        "registeredBy",
        "staffRemark",
        "userId",
      ].sort(),
    );
  });

  test("everything the generators read is copied", () => {
    for (const f of [
      "ratingNationalAtStart",
      "ratingInternationalAtStart",
      "startingRank",
      "active",
      "group",
      "koBracket",
      "withdrawnAt",
      "club",
      "federation",
    ] as const) {
      expect(PLAYER_FIELDS[f].kind).toBe("copy");
    }
    for (const f of [
      "status",
      "wamPhase",
      "koBracketType",
      "koRoundIndex",
      "koTiebreakStage",
      "koParentRoundNumber",
      "pairingSystem",
      "chess960Sp",
    ] as const) {
      expect(ROUND_FIELDS[f].kind).toBe("copy");
    }
    expect(STAGE_FIELDS.status.kind).toBe("copy");
  });

  test("copyRowData copies, blanks, remaps and leaves keys and timestamps to the database", () => {
    const data = copyRowData(
      {
        id: "p1",
        name: "Ann",
        email: "ann@example.org",
        userId: "u1",
        claimCode: "ABC",
        subgroupId: "sg1",
        tournamentId: "t-orig",
        active: false,
        withdrawnReason: "ill",
        createdAt: new Date(0),
        registeredBy: { name: "Mum" },
      },
      PLAYER_FIELDS,
      maps({ tournament: [["t-orig", "t-copy"]], subgroup: [["sg1", "sg1c"]] }),
    );
    expect(data).not.toHaveProperty("id");
    expect(data).not.toHaveProperty("createdAt");
    expect(data.name).toBe("Ann");
    expect(data.email).toBeNull();
    expect(data.userId).toBeNull();
    expect(data.claimCode).toBeNull();
    expect(data.registeredBy).toBe(Prisma.DbNull);
    expect(data.subgroupId).toBe("sg1c");
    expect(data.tournamentId).toBe("t-copy");
    expect(data.active).toBe(false);
    expect(data.withdrawnReason).toBe("ill");
  });

  test("null references stay null; a reference to a row that was not copied throws", () => {
    const m = maps({ tournament: [["t", "tc"]] });
    expect(copyRowData({ tournamentId: "t", subgroupId: null }, PLAYER_FIELDS, m).subgroupId).toBeNull();
    expect(() => copyRowData({ tournamentId: "t", subgroupId: "ghost" }, PLAYER_FIELDS, m)).toThrow(
      CopyReferenceError,
    );
  });

  test("manual knockout resolutions point at the copied player or team", () => {
    const data = copyRowData(
      {
        tournamentId: "t",
        stageId: null,
        koManualResolutions: [
          { slotNumber: 1, winnerId: "p1" },
          { slotNumber: 2, winnerId: "team9" },
        ],
      },
      ROUND_FIELDS,
      maps({ tournament: [["t", "tc"]], player: [["p1", "p1c"]], team: [["team9", "team9c"]] }),
    );
    expect(data.koManualResolutions).toEqual([
      { slotNumber: 1, winnerId: "p1c" },
      { slotNumber: 2, winnerId: "team9c" },
    ]);
    expect(
      copyRowData({ tournamentId: "t", koManualResolutions: null }, ROUND_FIELDS, maps({ tournament: [["t", "tc"]] }))
        .koManualResolutions,
    ).toBe(Prisma.DbNull);
  });

  test("a skipped column is left for the caller (a playoff stage's parent)", () => {
    const data = copyRowData(
      { tournamentId: "t", parentStageId: "s0", transitionRule: null },
      STAGE_FIELDS,
      maps({ tournament: [["t", "tc"]] }),
      ["parentStageId"],
    );
    expect(data).not.toHaveProperty("parentStageId");
    expect(data.transitionRule).toBe(Prisma.DbNull);
  });
});
