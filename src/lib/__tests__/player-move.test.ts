import {
  COPIED_PLAYER_FIELDS,
  MOVABLE_PLAYER_SELECT,
  assertMovable,
  buildCopiedPlayerData,
  buildMovedPlayerData,
  buildReactivatedData,
  buildWithdrawnSourceData,
  findReactivationCandidate,
  MOVE_REFUSALS,
  moveGroupIssue,
  moveLinkedRowIds,
  openGameBlock,
  phaseBlock,
  phaseChangeBlockCode,
  planPlayerMove,
  reactivationsOf,
  startedWhere,
  type MovablePlayer,
} from "@/lib/player-move";
import type { TournamentType } from "@/generated/prisma/client";
import type { MoveContext } from "@/lib/player-move";

/**
 * A baseline, fully-movable context. Individual tests override the one field
 * they want to violate, so precedence is testable in isolation.
 */
function baseCtx(overrides: Partial<MoveContext> = {}): MoveContext {
  return {
    source: { id: "A", eventId: "E1", startedRoundCount: 0 },
    destination: { id: "B", eventId: "E1", startedRoundCount: 0 },
    requestedPlayerIds: ["p1", "p2"],
    sourcePlayerIds: ["p1", "p2", "p3"],
    ...overrides,
  };
}

describe("assertMovable", () => {
  it("returns ok for a valid move", () => {
    expect(assertMovable(baseCtx())).toEqual({ ok: true });
  });

  describe("EMPTY_SELECTION", () => {
    it("blocks when no players are requested", () => {
      expect(assertMovable(baseCtx({ requestedPlayerIds: [] }))).toEqual({
        ok: false,
        reason: "EMPTY_SELECTION",
      });
    });

    it("wins over every lower-precedence violation", () => {
      // Empty selection AND same tournament AND null events AND started rounds AND missing players
      const ctx = baseCtx({
        requestedPlayerIds: [],
        source: { id: "X", eventId: null, startedRoundCount: 5 },
        destination: { id: "X", eventId: null, startedRoundCount: 5 },
        sourcePlayerIds: [],
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "EMPTY_SELECTION" });
    });
  });

  describe("SAME_TOURNAMENT", () => {
    it("blocks when source and destination are the same tournament", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: "E1", startedRoundCount: 0 },
        destination: { id: "A", eventId: "E1", startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "SAME_TOURNAMENT" });
    });

    it("wins over NO_EVENT (precedence)", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: null, startedRoundCount: 0 },
        destination: { id: "A", eventId: null, startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "SAME_TOURNAMENT" });
    });
  });

  describe("NO_EVENT", () => {
    it("blocks when source eventId is null", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: null, startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NO_EVENT" });
    });

    it("blocks when destination eventId is null", () => {
      const ctx = baseCtx({
        destination: { id: "B", eventId: null, startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NO_EVENT" });
    });

    it("blocks when both eventIds are null", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: null, startedRoundCount: 0 },
        destination: { id: "B", eventId: null, startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NO_EVENT" });
    });

    it("blocks when an eventId is undefined", () => {
      const ctx = baseCtx({
        source: {
          id: "A",
          eventId: undefined as unknown as string | null,
          startedRoundCount: 0,
        },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NO_EVENT" });
    });

    it("wins over NOT_SAME_EVENT (a null event short-circuits the differ check)", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: null, startedRoundCount: 0 },
        destination: { id: "B", eventId: "E2", startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NO_EVENT" });
    });
  });

  describe("NOT_SAME_EVENT", () => {
    it("blocks when both have eventIds but they differ", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: "E1", startedRoundCount: 0 },
        destination: { id: "B", eventId: "E2", startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NOT_SAME_EVENT" });
    });

    it("wins over a started source (no refusal of its own any more)", () => {
      const ctx = baseCtx({
        source: { id: "A", eventId: "E1", startedRoundCount: 3 },
        destination: { id: "B", eventId: "E2", startedRoundCount: 0 },
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "NOT_SAME_EVENT" });
    });
  });

  describe("a started source or target (Phase 4: planPlayerMove decides)", () => {
    it.each([
      [1, 0],
      [0, 1],
      [2, 3],
    ])("source %i / target %i started rounds: movable", (s, d) => {
      const ctx = baseCtx({
        source: { id: "A", eventId: "E1", startedRoundCount: s },
        destination: { id: "B", eventId: "E1", startedRoundCount: d },
      });
      expect(assertMovable(ctx)).toEqual({ ok: true });
    });

    it("PLAYER_NOT_IN_SOURCE still refuses in a started target", () => {
      const ctx = baseCtx({
        destination: { id: "B", eventId: "E1", startedRoundCount: 2 },
        requestedPlayerIds: ["ghost"],
        sourcePlayerIds: ["p1"],
      });
      expect(assertMovable(ctx)).toEqual({ ok: false, reason: "PLAYER_NOT_IN_SOURCE" });
    });
  });

  describe("PLAYER_NOT_IN_SOURCE", () => {
    it("blocks when a requested id is missing from the source", () => {
      const ctx = baseCtx({
        requestedPlayerIds: ["p1", "ghost"],
        sourcePlayerIds: ["p1", "p2"],
      });
      expect(assertMovable(ctx)).toEqual({
        ok: false,
        reason: "PLAYER_NOT_IN_SOURCE",
      });
    });

    it("blocks when the single requested id is not in the source at all", () => {
      const ctx = baseCtx({
        requestedPlayerIds: ["ghost"],
        sourcePlayerIds: ["p1", "p2"],
      });
      expect(assertMovable(ctx)).toEqual({
        ok: false,
        reason: "PLAYER_NOT_IN_SOURCE",
      });
    });

    it("allows duplicate requested ids as long as each belongs to the source", () => {
      const ctx = baseCtx({
        requestedPlayerIds: ["p1", "p1", "p2"],
        sourcePlayerIds: ["p1", "p2", "p3"],
      });
      expect(assertMovable(ctx)).toEqual({ ok: true });
    });

    it("blocks duplicate requested ids when the duplicated id is not in source", () => {
      const ctx = baseCtx({
        requestedPlayerIds: ["ghost", "ghost"],
        sourcePlayerIds: ["p1", "p2"],
      });
      expect(assertMovable(ctx)).toEqual({
        ok: false,
        reason: "PLAYER_NOT_IN_SOURCE",
      });
    });

    it("allows moving all source players", () => {
      const ctx = baseCtx({
        requestedPlayerIds: ["p1", "p2", "p3"],
        sourcePlayerIds: ["p1", "p2", "p3"],
      });
      expect(assertMovable(ctx)).toEqual({ ok: true });
    });
  });
});

describe("buildMovedPlayerData", () => {
  it("passes through tournamentId and startingRank", () => {
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest-123",
      startingRank: 7,
    });
    expect(data.tournamentId).toBe("dest-123");
    expect(data.startingRank).toBe(7);
  });

  it("clears every structure/seeding-bound field to null", () => {
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest-123",
      startingRank: 1,
    });
    expect(data.ratingNationalAtStart).toBeNull();
    expect(data.ratingInternationalAtStart).toBeNull();
    expect(data.boardNumberPair).toBeNull();
    expect(data.koBracket).toBeNull();
    expect(data.rankCorrection).toBeNull();
  });

  it("clears the source's grouping: WAM group and Swiss subgroup", () => {
    // `group` (WAM / Scheveningen group name) and `subgroupId` (a Subgroup
    // row of A) are A's structure; a subgroupId would even point into
    // another tournament.
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 2,
    }) as Record<string, unknown>;
    expect(data).toHaveProperty("group", null);
    expect(data).toHaveProperty("subgroupId", null);
  });

  it("clears boardNumberPair (relevant for team tournament types)", () => {
    // SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM seat players on boards in A;
    // re-parenting must drop that seating. Function is type-agnostic, so this
    // must always be null.
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 2,
    });
    expect(data.boardNumberPair).toBeNull();
  });

  it("clears koBracket (relevant for knockout tournament types)", () => {
    // KNOCKOUT / KNOCKOUT_TEAM place players into a bracket in A; that
    // placement is meaningless in B. Function is type-agnostic, so always null.
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 2,
    });
    expect(data.koBracket).toBeNull();
  });

  it("returns exactly the expected keys and no others (no identity clobbering)", () => {
    // Regression guard: identity fields (name/email/userId/claimCode/pointsAdd/
    // active) must NOT appear here, or re-parenting would null them out.
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 3,
    });
    expect(Object.keys(data).sort()).toEqual(
      [
        "boardNumberPair",
        "group",
        "koBracket",
        "rankCorrection",
        "ratingInternationalAtStart",
        "ratingNationalAtStart",
        "startingRank",
        "subgroupId",
        "tournamentId",
      ].sort()
    );
  });

  it("does not expose identity fields", () => {
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 3,
    }) as Record<string, unknown>;
    for (const forbidden of [
      "name",
      "email",
      "userId",
      "claimCode",
      "pointsAdd",
      "active",
      "id",
    ]) {
      expect(data).not.toHaveProperty(forbidden);
    }
  });

  it("supports startingRank of 0 (no defaulting/truthiness bug)", () => {
    const data = buildMovedPlayerData({
      destinationTournamentId: "dest",
      startingRank: 0,
    });
    expect(data.startingRank).toBe(0);
  });
});

describe("planPlayerMove", () => {
  it("before either started: re-point, nothing to accept", () => {
    expect(planPlayerMove({ sourceStarted: false, destStarted: false })).toEqual({
      phase: "before-start",
      mode: "repoint",
      lateEntryInTarget: false,
      blocks: [],
    });
  });

  it("only the target started: re-point as a late entrant, MOVE_DEST_STARTED", () => {
    expect(planPlayerMove({ sourceStarted: false, destStarted: true })).toEqual({
      phase: "target-started",
      mode: "repoint",
      lateEntryInTarget: true,
      blocks: ["MOVE_DEST_STARTED"],
    });
  });

  it("the source started: withdraw there, a row in the target, MOVE_SOURCE_STARTED", () => {
    expect(planPlayerMove({ sourceStarted: true, destStarted: false })).toEqual({
      phase: "source-started",
      mode: "withdraw-and-copy",
      lateEntryInTarget: false,
      blocks: ["MOVE_SOURCE_STARTED"],
    });
  });

  it("both started: withdraw and copy, a late entrant in the target, one acknowledgement", () => {
    expect(planPlayerMove({ sourceStarted: true, destStarted: true })).toEqual({
      phase: "both-started",
      mode: "withdraw-and-copy",
      lateEntryInTarget: true,
      blocks: ["MOVE_SOURCE_STARTED"],
    });
  });
});

const SOURCE: MovablePlayer & { claimCode: string; pointsAdd: number; group: string; koBracket: string } = {
  name: "Mover",
  email: "m@example.com",
  title: "FM",
  ratingNational: 2050,
  ratingInternational: 2100,
  fideId: "123",
  nationalId: "N-9",
  birthDate: new Date("1990-01-01"),
  federation: "GER",
  sex: "m",
  club: "SC",
  clubNumber: 42,
  klassenstufe: null,
  publicRemark: "Arrives in round 2",
  staffRemark: "Pays on site",
  pkz: "P1",
  dwzIndex: 3,
  kFactor: null,
  type: null,
  userId: "u1",
  preferredLocale: "de",
  profileConsent: "OPT_IN",
  photoConsent: true,
  acceptedRulesVersion: "r1",
  acceptedPrivacyVersion: "p1",
  entryFeeStatus: "PAID",
  feeAmount: "20.00",
  feeTier: { kind: "NORMAL" },
  feeMethod: "CASH",
  feePaidAt: new Date("2026-05-01T10:00:00.000Z"),
  registeredBy: null,
  claimCode: "123456",
  pointsAdd: 1,
  group: "A",
  koBracket: "W",
};

describe("buildCopiedPlayerData", () => {
  it("copies identity, ratings, club, federation, the user link and the consents", () => {
    const data = buildCopiedPlayerData(SOURCE, { destinationTournamentId: "B", startingRank: 7, destStarted: false });
    for (const f of COPIED_PLAYER_FIELDS) {
      if (f === "registeredBy") continue;
      expect(data[f], f).toEqual(SOURCE[f]);
    }
    expect(data).toMatchObject({ tournamentId: "B", startingRank: 7, active: true });
  });

  it("carries both remarks to the copied row", () => {
    const data = buildCopiedPlayerData(SOURCE, { destinationTournamentId: "B", startingRank: 7, destStarted: false });
    expect(data).toMatchObject({ publicRemark: "Arrives in round 2", staffRemark: "Pays on site" });
    expect(MOVABLE_PLAYER_SELECT).toMatchObject({ publicRemark: true, staffRemark: true });
  });

  it("never copies the claim code (unique per row), pointsAdd or A's seeding / grouping", () => {
    const data = buildCopiedPlayerData(SOURCE, { destinationTournamentId: "B", startingRank: 1, destStarted: false });
    for (const f of ["claimCode", "pointsAdd", "group", "koBracket", "subgroupId", "withdrawnAt", "id"]) {
      expect(data, f).not.toHaveProperty(f);
    }
    expect(data).not.toHaveProperty("registeredBy");
  });

  it("the rating snapshot: now when the target started, at its round 1 otherwise", () => {
    expect(buildCopiedPlayerData(SOURCE, { destinationTournamentId: "B", startingRank: 1, destStarted: true })).toMatchObject({
      ratingNationalAtStart: 2050,
      ratingInternationalAtStart: 2100,
    });
    expect(buildCopiedPlayerData(SOURCE, { destinationTournamentId: "B", startingRank: 1, destStarted: false })).toMatchObject({
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
    });
  });
});

describe("withdrawal and reactivation", () => {
  it("the source row is withdrawn with the reason", () => {
    const now = new Date("2026-11-30T10:00:00Z");
    expect(buildWithdrawnSourceData({ now, reason: "Moved to B" })).toEqual({
      active: false,
      withdrawnAt: now,
      withdrawnReason: "Moved to B",
    });
    expect(buildReactivatedData()).toEqual({ active: true, withdrawnAt: null, withdrawnReason: null });
  });

  const row = (id: string, over: Partial<{ active: boolean; userId: string; fideId: string; nationalId: string }> = {}) => ({
    id,
    active: false,
    userId: null,
    fideId: null,
    nationalId: null,
    ...over,
  });
  const mover = { userId: "u1", fideId: "123", nationalId: "N-9" };

  it("the recorded move link wins", () => {
    expect(findReactivationCandidate(mover, [row("a", { userId: "u1" }), row("b")], ["b"])).toBe("b");
  });

  it("then exactly one withdrawn row by userId, FIDE id, national id", () => {
    expect(findReactivationCandidate(mover, [row("a", { userId: "u1" })])).toBe("a");
    expect(findReactivationCandidate({ ...mover, userId: null }, [row("a", { fideId: "123" })])).toBe("a");
    expect(findReactivationCandidate({ userId: null, fideId: null, nationalId: "N-9" }, [row("a", { nationalId: "N-9" })])).toBe("a");
  });

  it("an active row is never reactivated; two matches are ambiguous; no key, no match", () => {
    expect(findReactivationCandidate(mover, [row("a", { userId: "u1", active: true })])).toBeNull();
    expect(findReactivationCandidate(mover, [row("a", { userId: "u1" }), row("b", { userId: "u1" })])).toBeNull();
    expect(findReactivationCandidate({ userId: null, fideId: null, nationalId: null }, [row("a")])).toBeNull();
    expect(findReactivationCandidate({ userId: " ", fideId: null, nationalId: null }, [row("a", { userId: " " })])).toBeNull();
  });
});

describe("MOVE_REFUSALS", () => {
  it.each([
    ["EMPTY_SELECTION", 400, "moveEmptySelection"],
    ["SAME_TOURNAMENT", 400, "moveSameTournament"],
    ["NO_EVENT", 409, "moveNoEvent"],
    ["NOT_SAME_EVENT", 409, "moveNotSameEvent"],
    ["PLAYER_NOT_IN_SOURCE", 404, "movePlayerNotInSource"],
  ] as const)("%s → %i apiError.%s", (reason, status, key) => {
    expect(MOVE_REFUSALS[reason]).toEqual({ status, key });
  });
});

describe("startedWhere", () => {
  it("counts every round but a PENDING placeholder", () => {
    expect(startedWhere("t1")).toEqual({ tournamentId: "t1", status: { not: "PENDING" } });
  });
});

describe("moveGroupIssue", () => {
  const types: [TournamentType, boolean][] = [
    ["SWISS", false],
    ["ROUND_ROBIN", false],
    ["WAM", true],
    ["KNOCKOUT", false],
    ["SWISS_TEAM", false],
    ["RR_TEAM", false],
    ["KNOCKOUT_TEAM", false],
  ];
  it.each(types)("a group into a %s target: allowed %s", (type, allowed) => {
    expect(moveGroupIssue("A", type)).toEqual(
      allowed ? null : { path: ["group"], message: "group: the destination is not a WAM" },
    );
  });
  it.each(types)("no group into a %s target is fine", (type) => {
    expect(moveGroupIssue(undefined, type)).toBeNull();
  });
});

describe("moveLinkedRowIds", () => {
  const audit = (meta: unknown) => ({ payload: { meta } });
  const audits = [
    audit({ fromTournamentId: "B", moves: [{ sourcePlayerId: "b1", targetPlayerId: "a1" }, { sourcePlayerId: "b2", targetPlayerId: "a2" }] }),
    audit({ fromTournamentId: "C", moves: [{ sourcePlayerId: "c1", targetPlayerId: "a1" }] }),
    audit({ fromTournamentId: "B" }), // no moves recorded
    { payload: null },
    audit({ fromTournamentId: "B", moves: [{ sourcePlayerId: "b3", targetPlayerId: "a1" }] }),
  ];
  it.each([
    ["a1", "B", ["b1", "b3"]],
    ["a2", "B", ["b2"]],
    ["a1", "C", ["c1"]],
    ["a3", "B", []],
    ["a1", "D", []],
  ] as const)("mover %s, moved from %s → %j", (mover, from, expected) => {
    expect(moveLinkedRowIds(audits, from, mover)).toEqual(expected);
  });
});

describe("reactivationsOf", () => {
  it("lists the reactivated movers in their order", () => {
    const ordered = [
      { id: "p1", name: "One" },
      { id: "p2", name: "Two" },
      { id: "p3", name: "Three" },
    ];
    expect(reactivationsOf(ordered, new Map([["p3", "t3"], ["p1", "t1"]]))).toEqual([
      { sourcePlayerId: "p1", targetPlayerId: "t1", name: "One" },
      { sourcePlayerId: "p3", targetPlayerId: "t3", name: "Three" },
    ]);
    expect(reactivationsOf(ordered, new Map())).toEqual([]);
  });
});

describe("phaseBlock", () => {
  it("names both tournaments and who returns, and lists the reactivations", () => {
    const reactivations = [{ sourcePlayerId: "p1", targetPlayerId: "t1", name: "One" }];
    expect(phaseBlock("MOVE_DEST_STARTED", { source: "A", target: "B" }, { returning: "One returns", reactivations })).toEqual({
      code: "MOVE_DEST_STARTED",
      error: { ns: "blocks", key: "reason.MOVE_DEST_STARTED", params: { source: "A", target: "B", returning: "One returns" } },
      params: { source: "A", target: "B", returning: "One returns" },
      extra: { reactivations },
    });
  });
});

describe("phaseChangeBlockCode", () => {
  const plan = ([sourceStarted, destStarted]: readonly [boolean, boolean]) => planPlayerMove({ sourceStarted, destStarted });
  it.each([
    // recheck (source, dest), locked (source, dest), code
    [[false, false], [false, false], undefined],
    [[true, true], [true, true], undefined],
    [[true, false], [false, false], "MOVE_SOURCE_STARTED"],
    [[false, true], [false, false], "MOVE_DEST_STARTED"],
    [[true, false], [false, true], "MOVE_SOURCE_STARTED"],
    // Same blocks, another phase: the first block of the recheck.
    [[true, true], [true, false], "MOVE_SOURCE_STARTED"],
    // A recheck without blocks against a started lock (cannot happen: rounds are never un-started under the locks).
    [[false, false], [false, true], "MOVE_DEST_STARTED"],
  ] as const)("recheck %j vs locked %j → %s", (recheck, locked, code) => {
    expect(phaseChangeBlockCode(plan(recheck), plan(locked))).toBe(code);
  });
});

describe("openGameBlock", () => {
  it("names the movers with an open game in mover order, the first open round and the source", () => {
    const ordered = [
      { id: "p1", name: "One" },
      { id: "p2", name: "Two" },
      { id: "p3", name: "Three" },
    ];
    expect(openGameBlock({ players: ["p3", "p1"], round: 4 }, ordered, "Open A")).toEqual({
      code: "MOVE_OPEN_GAME",
      error: { ns: "blocks", key: "reason.MOVE_OPEN_GAME", params: { names: "One, Three", round: 4, source: "Open A" } },
      params: { names: "One, Three", round: 4, source: "Open A" },
    });
  });
});
