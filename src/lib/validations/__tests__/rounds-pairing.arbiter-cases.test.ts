/**
 * Arbiter view of the round-level request bodies: entering results, the
 * pairing editors (individual and team), colour swaps, exclusions, knockout
 * tie resolution, Chess960 overrides, force-complete and the random fill of a
 * test copy.
 */
import { describe, expect, it } from "vitest";
import {
  forceCompleteRoundSchema,
  updateBoardPlayersSchema,
  updateResultsSchema,
  updateTeamResultsSchema,
} from "../round";
import {
  batchPairingMutationSchema,
  exclusionPutSchema,
  regenerateRoundSchema,
  resolveTiedMatchSchema,
  swapColorsSchema,
  teamPairingMutationSchema,
} from "../pairing";
import { startingPositionOverrideSchema } from "../chess960";
import { fillRandomSchema } from "../fill-random";
import { checkInScanSchema, manualCheckInSchema } from "../check-in";
import { tournamentCopySchema } from "../tournament-copy";
import { wamGroupsCreateSchema } from "../wam";
import { subgroupMembersSchema, subgroupNameSchema } from "../subgroup";

describe("result entry", () => {
  it("a whole round of mixed results is accepted", () => {
    const results = [
      { pairingId: "g1", result: "WHITE_WIN" },
      { pairingId: "g2", result: "DRAW" },
      { pairingId: "g3", result: "BLACK_WIN_FORFEIT" },
      { pairingId: "g4", result: "DOUBLE_FORFEIT" },
    ];
    expect(updateResultsSchema.safeParse({ results }).success).toBe(true);
  });

  it.each([["1-0"], ["½-½"], ["white_win"], ["BYE"], ["HALF_POINT_BYE"], [null]])(
    "refuses the result %j",
    (result) => {
      expect(updateResultsSchema.safeParse({ results: [{ pairingId: "g", result }] }).success).toBe(false);
    },
  );

  it("an empty pairing id is refused", () => {
    expect(updateResultsSchema.safeParse({ results: [{ pairingId: "", result: "DRAW" }] }).success).toBe(false);
  });

  it("a team board takes the same result set", () => {
    expect(
      updateTeamResultsSchema.safeParse({ boardResults: [{ boardPairingId: "b1", result: "DRAW_FORFEIT" }] }).success,
    ).toBe(true);
    expect(updateTeamResultsSchema.safeParse({ boardResults: [] }).success).toBe(false);
  });

  it("a lineup edit needs both board players", () => {
    expect(
      updateBoardPlayersSchema.safeParse({
        boardPlayerUpdates: [{ boardPairingId: "b", whitePlayerId: "w", blackPlayerId: "" }],
      }).success,
    ).toBe(false);
  });
});

describe("force-complete a stuck round", () => {
  it.each([
    ["DOUBLE_FORFEIT", true],
    ["DRAW_FORFEIT", true],
    ["WHITE_WIN_FORFEIT", true],
    ["DRAW", false], // a played result cannot be invented for open games
    ["WHITE_WIN", false],
  ])("result %s → valid %s", (result, valid) => {
    expect(forceCompleteRoundSchema.safeParse({ action: "forceComplete", result }).success).toBe(valid);
  });

  it("without a result (default double forfeit) and without acknowledgements is valid", () => {
    expect(forceCompleteRoundSchema.safeParse({ action: "forceComplete" }).success).toBe(true);
  });
});

describe("individual pairing editor", () => {
  it("an empty body is a no-op with three empty lists", () => {
    const r = batchPairingMutationSchema.safeParse({});
    expect(r.success && r.data).toEqual({ updates: [], deletions: [], additions: [] });
  });

  it.each([
    [{ whitePlayerId: "p1", blackPlayerId: null, boardNumber: 12 }, true], // a bye
    [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 1 }, true],
    [{ whitePlayerId: "", blackPlayerId: "p2", boardNumber: 1 }, false],
    [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 0 }, false],
    [{ whitePlayerId: "p1", blackPlayerId: "p2", boardNumber: 2.5 }, false],
    [{ whitePlayerId: "p1", boardNumber: 1 }, false], // bye must be explicit null
  ])("addition %j → valid %s", (addition, valid) => {
    expect(batchPairingMutationSchema.safeParse({ additions: [addition] }).success).toBe(valid);
  });

  it("a deletion id may not be empty", () => {
    expect(batchPairingMutationSchema.safeParse({ deletions: [""] }).success).toBe(false);
  });
});

describe("team pairing editor", () => {
  it.each([
    [{ homeTeamId: "t1", awayTeamId: "t2" }, true],
    [{ homeTeamId: "t1", awayTeamId: null }, true], // team bye
    [{ homeTeamId: "t1", awayTeamId: "t2", position: 1 }, true],
    [{ homeTeamId: "t1", awayTeamId: "t2", position: 0 }, false],
    [{ homeTeamId: "t1", awayTeamId: "" }, false],
    [{ homeTeamId: "", awayTeamId: "t2" }, false],
  ])("addition %j → valid %s", (addition, valid) => {
    expect(teamPairingMutationSchema.safeParse({ additions: [addition] }).success).toBe(valid);
  });

  it("an update needs the team pairing id", () => {
    expect(
      teamPairingMutationSchema.safeParse({ updates: [{ homeTeamId: "a", awayTeamId: "b" }] }).success,
    ).toBe(false);
    expect(
      teamPairingMutationSchema.safeParse({ updates: [{ teamPairingId: "m1", homeTeamId: "a", awayTeamId: "b" }] })
        .success,
    ).toBe(true);
  });
});

describe("colour swap, regenerate, exclusions, knockout ties", () => {
  it("a colour swap needs at least one game", () => {
    expect(swapColorsSchema.safeParse({ pairingIds: [] }).success).toBe(false);
    expect(swapColorsSchema.safeParse({ pairingIds: ["g1", "g2"] }).success).toBe(true);
  });

  it("regenerate: empty body is a full regenerate, keepPaired must be boolean", () => {
    expect(regenerateRoundSchema.safeParse({}).success).toBe(true);
    expect(regenerateRoundSchema.safeParse({ keepPaired: "yes" }).success).toBe(false);
  });

  it("exclusions may be cleared with an empty list", () => {
    expect(exclusionPutSchema.safeParse({ playerIds: [] }).success).toBe(true);
  });

  it.each([
    [{ slotNumber: 1, winnerId: "p1" }, true],
    [{ slotNumber: 0, winnerId: "p1" }, false],
    [{ slotNumber: 1, winnerId: "" }, false],
    [{ slotNumber: 1.5, winnerId: "p1" }, false],
  ])("resolve tied match %j → valid %s", (body, valid) => {
    expect(resolveTiedMatchSchema.safeParse(body).success).toBe(valid);
  });
});

describe("Chess960 starting position override", () => {
  it.each([
    [{ sp: 0 }, true],
    [{ sp: 959 }, true],
    [{ sp: 960 }, false],
    [{ sp: -1 }, false],
    [{ fen: "bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w KQkq - 0 1" }, true],
    [{ fen: "" }, false],
    [{ fen: "x".repeat(121) }, false],
    [{ redraw: true }, true],
    [{ redraw: false }, false],
    [{}, false], // nothing to do
    [{ sp: 1, redraw: true }, false], // two actions
    [{ sp: 1, fen: "x" }, false],
    [{ sp: 1, pairingId: "g1" }, true],
    [{ sp: 1, pairingId: "g1", boardPairingId: "b1" }, false],
  ])("%j → valid %s", (body, valid) => {
    expect(startingPositionOverrideSchema.safeParse(body).success).toBe(valid);
  });
});

describe("random fill of a test copy", () => {
  it.each([
    [{}, true],
    [{ seed: 0 }, true],
    [{ seed: 4294967295 }, true],
    [{ seed: 4294967296 }, false],
    [{ seed: -1 }, false],
    [{ seed: 1.5 }, false],
    [{ drawRate: 0, forfeitRate: 0 }, true],
    [{ drawRate: 1, forfeitRate: 1 }, true],
    [{ drawRate: 1.01 }, false],
    [{ forfeitRate: -0.1 }, false],
  ])("%j → valid %s", (body, valid) => {
    expect(fillRandomSchema.safeParse(body).success).toBe(valid);
  });
});

describe("small arbiter bodies", () => {
  it("manual check-in needs a player id", () => {
    expect(manualCheckInSchema.safeParse({ playerId: "" }).success).toBe(false);
    expect(manualCheckInSchema.safeParse({ playerId: "p" }).success).toBe(true);
  });

  it("a QR scan signature, when present, may not be empty", () => {
    expect(checkInScanSchema.safeParse({ playerId: "p", signature: "" }).success).toBe(false);
    expect(checkInScanSchema.safeParse({ playerId: "p" }).success).toBe(true);
  });

  it("a tournament copy body is two optional booleans", () => {
    expect(tournamentCopySchema.safeParse({}).success).toBe(true);
    expect(tournamentCopySchema.safeParse({ test: true, withRounds: true }).success).toBe(true);
    expect(tournamentCopySchema.safeParse({ test: "true" }).success).toBe(false);
  });

  it.each([
    ["SEQUENTIAL", true],
    ["SERPENTINE", true],
    ["RANDOM", true],
    ["serpentine", false],
    ["BY_RATING", false],
  ])("WAM group method %s → valid %s", (method, valid) => {
    expect(wamGroupsCreateSchema.safeParse({ method }).success).toBe(valid);
  });

  it.each([
    ["Damen", true, "Damen"],
    ["  Jugend  ", true, "Jugend"],
    ["   ", false, undefined],
    ["x".repeat(50), true, "x".repeat(50)],
    ["x".repeat(51), false, undefined],
  ])("subgroup name %j → valid %s", (name, valid, stored) => {
    const r = subgroupNameSchema.safeParse({ name });
    expect(r.success).toBe(valid);
    if (r.success) expect(r.data.name).toBe(stored);
  });

  it("subgroup members: up to 500 players", () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
    expect(subgroupMembersSchema.safeParse({ playerIds: ids(500) }).success).toBe(true);
    expect(subgroupMembersSchema.safeParse({ playerIds: ids(501) }).success).toBe(false);
  });
});
