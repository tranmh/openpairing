/**
 * Arbiter cases for test copies (docs/plans/arbiter-flexibility.md, Phase 6):
 * the rehearsal copy of a real tournament. It must pair its next round
 * exactly like the original (everything a generator reads is copied), never
 * reach a real person (personal and portal state blanked), never point into
 * the original (every reference remapped or refused), and its refusals must
 * name the way out.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  BOARD_PAIRING_FIELDS,
  CopyReferenceError,
  EXCLUDED_ROUND_FIELDS,
  PAIRING_FIELDS,
  PLAYER_FIELDS,
  ROUND_FIELDS,
  STAGE_SLOT_FIELDS,
  TEAM_PAIRING_FIELDS,
  copyRowData,
  remapResolutions,
  type IdMaps,
  type IdSpace,
} from "../copy-fields";
import { writeCopyRows, type CopySource } from "../copy-with-rounds";
import {
  ON_REAL_TOURNAMENT,
  REAL_TOURNAMENT,
  copyRoundsNeedsTestBlock,
  fillRandomNotTestCopyBlock,
  restoreTestCopyOverRealBlock,
  testCopyNoMailBlock,
  testCopyNotPublicBlock,
  testCopyRatingExportBlock,
} from "..";

vi.mock("@/lib/db", () => ({ db: {} }));

type Rec = Record<string, unknown>;

function maps(entries: Partial<Record<IdSpace, [string, string][]>> = {}): IdMaps {
  const spaces: IdSpace[] = ["tournament", "player", "team", "subgroup", "stage", "stageGroup", "round", "teamPairing"];
  return Object.fromEntries(spaces.map((s) => [s, new Map(entries[s] ?? [])])) as unknown as IdMaps;
}

// ─── Filters and blocks ──────────────────────────────────────────────────────

describe("REAL_TOURNAMENT filters", () => {
  it("keep real tournaments only, directly and through a relation", () => {
    expect(REAL_TOURNAMENT).toEqual({ isTestCopy: false });
    expect(ON_REAL_TOURNAMENT).toEqual({ tournament: { isTestCopy: false } });
  });
});

describe("restoreTestCopyOverRealBlock", () => {
  it.each([
    ["a test copy's backup over a real tournament", { isTestCopy: true }, false, "RESTORE_TEST_COPY_OVER_REAL"],
    ["a test copy's backup over a test copy", { isTestCopy: true }, true, null],
    ["a real backup over a real tournament", { isTestCopy: false }, false, null],
    ["a real backup over a test copy", { isTestCopy: false }, true, null],
    ["an older backup (no flag) over a real tournament", {}, false, null],
    ["a flag written as the string 'true'", { isTestCopy: "true" }, false, null],
    ["a flag written as 1", { isTestCopy: 1 }, false, null],
  ])("%s → %s", (_label, backupTournament, targetIsTest, expected) => {
    const block = restoreTestCopyOverRealBlock({ name: "Open", isTestCopy: targetIsTest }, backupTournament);
    expect(block?.code ?? null).toBe(expected);
  });

  it("names the real tournament that is protected", () => {
    expect(restoreTestCopyOverRealBlock({ name: "Stadtmeisterschaft Göppingen", isTestCopy: false }, { isTestCopy: true })?.params).toEqual({
      name: "Stadtmeisterschaft Göppingen",
    });
  });
});

describe("test-copy refusals", () => {
  it.each([
    ["rating export", testCopyRatingExportBlock, "TEST_COPY_RATING_EXPORT"],
    ["mail", testCopyNoMailBlock, "TEST_COPY_NO_MAIL"],
  ] as const)("%s of a copy whose original still exists: offers to open the original", (_label, fn, code) => {
    expect(fn("ORIG")).toMatchObject({ code, workarounds: ["openOriginal"], workaroundParams: { openOriginal: { tournamentId: "ORIG" } } });
  });

  it.each([
    ["rating export", testCopyRatingExportBlock],
    ["mail", testCopyNoMailBlock],
  ] as const)("%s of a copy whose original was deleted: no dead link offered", (_label, fn) => {
    const block = fn(null);
    expect(block.workarounds).toEqual([]);
    expect(block).not.toHaveProperty("workaroundParams");
  });

  it("an empty original id counts as no original", () => {
    expect(testCopyNoMailBlock("").workarounds).toEqual([]);
  });

  it("random results asked of a real tournament name it", () => {
    expect(fillRandomNotTestCopyBlock("Bezirksliga")).toMatchObject({ code: "FILL_RANDOM_NOT_TEST_COPY", params: { name: "Bezirksliga" } });
  });

  it("publishing a test copy and copying rounds into a normal copy are their own codes", () => {
    expect(testCopyNotPublicBlock().code).toBe("TEST_COPY_NOT_PUBLIC");
    expect(copyRoundsNeedsTestBlock().code).toBe("COPY_ROUNDS_NEEDS_TEST");
  });

  it("every refusal points at a tournamentApi message key", () => {
    for (const b of [testCopyNotPublicBlock(), testCopyRatingExportBlock(null), testCopyNoMailBlock(null), copyRoundsNeedsTestBlock(), fillRandomNotTestCopyBlock("x"), restoreTestCopyOverRealBlock({ name: "x", isTestCopy: false }, { isTestCopy: true })!]) {
      expect(b.error).toEqual({ ns: "tournamentApi", key: expect.stringMatching(/^[a-z][A-Za-z]+$/) });
    }
  });
});

// ─── The copy/blank table on real rows ───────────────────────────────────────

describe("copyRowData", () => {
  const m = maps({ tournament: [["T", "C"]], player: [["P1", "Q1"], ["P2", "Q2"]], round: [["R1", "S1"]], subgroup: [["SG", "SG'"]] });

  it("a withdrawn player of the original is withdrawn in the copy; ratings, start ratings and group survive", () => {
    const row = copyRowData(
      { id: "P1", tournamentId: "T", name: "A", active: false, withdrawnAt: "2026-03-01", withdrawnReason: "krank", ratingNational: 1800, ratingNationalAtStart: 1750, group: "2", startingRank: 4, subgroupId: "SG" },
      PLAYER_FIELDS,
      m,
    );
    expect(row).toMatchObject({ tournamentId: "C", active: false, withdrawnAt: "2026-03-01", withdrawnReason: "krank", ratingNational: 1800, ratingNationalAtStart: 1750, group: "2", startingRank: 4, subgroupId: "SG'" });
    expect(row).not.toHaveProperty("id");
  });

  it("a player's e-mail, account, claim code, consents and remarks never reach the copy", () => {
    const row = copyRowData(
      { email: "a@b.de", userId: "U1", claimCode: "C", profileConsent: "OPT_IN", photoConsent: true, publicRemark: "x", staffRemark: "y", registeredBy: { name: "Mum" }, firstPortalVisitAt: "2026-01-01", acceptedRulesVersion: "1", acceptedPrivacyVersion: "1", tournamentId: "T" },
      PLAYER_FIELDS,
      m,
    );
    expect(row).toMatchObject({ email: null, userId: null, claimCode: null, profileConsent: "NONE", photoConsent: false, publicRemark: null, staffRemark: null, firstPortalVisitAt: null, acceptedRulesVersion: null, acceptedPrivacyVersion: null });
    expect(row.registeredBy).toBe(Prisma.DbNull);
  });

  it("a bye (no black player) stays a bye; the result and board are copied", () => {
    const row = copyRowData({ roundId: "R1", whitePlayerId: "P1", blackPlayerId: null, result: "BYE", boardNumber: 9, isManual: true }, PAIRING_FIELDS, m);
    expect(row).toMatchObject({ roundId: "S1", whitePlayerId: "Q1", blackPlayerId: null, result: "BYE", boardNumber: 9, isManual: true });
  });

  it("a game pointing at a player who was not copied is refused (never pointed into the original)", () => {
    expect(() => copyRowData({ roundId: "R1", whitePlayerId: "P1", blackPlayerId: "P9" }, PAIRING_FIELDS, m)).toThrow(CopyReferenceError);
    expect(() => copyRowData({ roundId: "R1", whitePlayerId: "P1", blackPlayerId: "P9" }, PAIRING_FIELDS, m)).toThrow("player P9");
  });

  it("a team board keeps its recorded side (whiteIsHome) and its result", () => {
    const row = copyRowData({ teamPairingId: "TP", whitePlayerId: "P1", blackPlayerId: "P2", result: "DRAW", whiteIsHome: false, boardNumber: 2 }, BOARD_PAIRING_FIELDS, maps({ player: [["P1", "Q1"], ["P2", "Q2"]], teamPairing: [["TP", "TP'"]] }));
    expect(row).toEqual({ boardNumber: 2, result: "DRAW", chess960Sp: undefined, whiteIsHome: false, teamPairingId: "TP'", whitePlayerId: "Q1", blackPlayerId: "Q2" });
  });

  it("a team bye (no away team) stays one", () => {
    const row = copyRowData({ roundId: "R1", homeTeamId: "A", awayTeamId: null }, TEAM_PAIRING_FIELDS, maps({ round: [["R1", "S1"]], team: [["A", "A'"]] }));
    expect(row).toMatchObject({ homeTeamId: "A'", awayTeamId: null });
  });

  it("an announced bye is copied with its status, requester and note (the Swiss engine reads it)", () => {
    const row = copyRowData({ playerId: "P2", roundId: "R1", status: "APPROVED", requestedBy: "PLAYER", requestedAt: "2026-03-01", note: "Urlaub" }, EXCLUDED_ROUND_FIELDS, m);
    expect(row).toEqual({ status: "APPROVED", requestedBy: "PLAYER", requestedAt: "2026-03-01", note: "Urlaub", playerId: "Q2", roundId: "S1" });
  });

  it("a round keeps its system, phase and knockout columns; no resolution → SQL NULL", () => {
    const row = copyRowData(
      { tournamentId: "T", stageId: null, roundNumber: 3, status: "IN_PROGRESS", wamPhase: "KO", koBracketType: "LOSER", koRoundIndex: 2, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, chess960Sp: 518, pairingSystem: "KNOCKOUT" },
      ROUND_FIELDS,
      m,
    );
    expect(row).toMatchObject({ tournamentId: "C", stageId: null, roundNumber: 3, status: "IN_PROGRESS", wamPhase: "KO", koBracketType: "LOSER", koRoundIndex: 2, chess960Sp: 518, pairingSystem: "KNOCKOUT" });
    expect(row.koManualResolutions).toBe(Prisma.DbNull);
  });

  it("a slot of a team stage keeps its team; the player stays null", () => {
    const row = copyRowData({ stageId: "S", groupId: null, playerId: null, teamId: "A", seed: 3, entryRank: 3 }, STAGE_SLOT_FIELDS, maps({ stage: [["S", "S'"]], team: [["A", "A'"]] }));
    expect(row).toEqual({ seed: 3, entryRank: 3, stageId: "S'", groupId: null, playerId: null, teamId: "A'" });
  });
});

describe("remapResolutions", () => {
  const m = maps({ player: [["P1", "Q1"]], team: [["A", "A'"]] });

  it.each([
    ["null", null],
    ["undefined", undefined],
  ])("%s → SQL NULL", (_label, raw) => {
    expect(remapResolutions(raw, m)).toBe(Prisma.DbNull);
  });

  it("player and team winners map to their copies", () => {
    expect(remapResolutions([{ slotNumber: 1, winnerId: "P1" }, { slotNumber: 2, winnerId: "A" }], m)).toEqual([
      { slotNumber: 1, winnerId: "Q1" },
      { slotNumber: 2, winnerId: "A'" },
    ]);
  });

  it("a winner who was not copied is refused, not left pointing into the original", () => {
    expect(() => remapResolutions([{ slotNumber: 1, winnerId: "GONE" }], m)).toThrow(CopyReferenceError);
  });

  it("a legacy map (not an array), non-object entries and entries without a winner pass through", () => {
    expect(remapResolutions({ "slot-1": "P1" }, m)).toEqual({ "slot-1": "P1" });
    expect(remapResolutions([null, { slotNumber: 3 }], m)).toEqual([null, { slotNumber: 3 }]);
  });

  it("an empty list stays an empty list", () => {
    expect(remapResolutions([], m)).toEqual([]);
  });
});

// ─── writeCopyRows: a copy with rounds ───────────────────────────────────────

function fakeTx() {
  const writes: Array<{ model: string; op: string; data: unknown; where?: unknown }> = [];
  let n = 0;
  const model = (name: string) => ({
    create: vi.fn(async ({ data }: { data: Rec }) => {
      writes.push({ model: name, op: "create", data });
      return { id: `${name}-${++n}` };
    }),
    createMany: vi.fn(async ({ data }: { data: Rec[] }) => {
      writes.push({ model: name, op: "createMany", data });
      return { count: data.length };
    }),
    update: vi.fn(async ({ where, data }: { where: unknown; data: Rec }) => {
      writes.push({ model: name, op: "update", data, where });
      return {};
    }),
  });
  const tx = Object.fromEntries(
    ["subgroup", "player", "team", "teamMember", "teamPenalty", "stage", "stageGroup", "stageSlot", "round", "pairing", "teamPairing", "boardPairing", "excludedRound"].map((m) => [m, model(m)]),
  );
  return { tx: tx as never, writes };
}

const p = (id: string, rank: number, over: Rec = {}) => ({ id, tournamentId: "T", name: id, startingRank: rank, active: true, email: `${id}@x.de`, userId: `U-${id}`, subgroupId: null, ...over });

function source(over: Rec = {}): CopySource {
  return {
    id: "T",
    subgroups: [],
    players: [],
    teams: [],
    stages: [],
    roundsList: [],
    ...over,
  } as unknown as CopySource;
}

describe("writeCopyRows", () => {
  it("a tournament without players or rounds writes nothing and returns the tournament mapping", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(tx, source(), "C");
    expect(writes).toEqual([]);
    expect(m.tournament.get("T")).toBe("C");
  });

  it("a Swiss round with a bye: games point at the copied players and the copied round", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        players: [p("A", 1), p("B", 2), p("C", 3)],
        roundsList: [
          {
            id: "R1", tournamentId: "T", stageId: null, roundNumber: 1, status: "COMPLETED", koManualResolutions: null,
            pairings: [
              { id: "g1", roundId: "R1", boardNumber: 1, whitePlayerId: "A", blackPlayerId: "B", result: "WHITE_WIN" },
              { id: "g2", roundId: "R1", boardNumber: 2, whitePlayerId: "C", blackPlayerId: null, result: "BYE" },
            ],
            teamPairings: [],
            excludedRounds: [],
          },
        ],
      }),
      "C",
    );
    const games = writes.find((w) => w.model === "pairing")!.data as Rec[];
    expect(games).toEqual([
      expect.objectContaining({ roundId: m.round.get("R1"), whitePlayerId: m.player.get("A"), blackPlayerId: m.player.get("B"), result: "WHITE_WIN" }),
      expect.objectContaining({ roundId: m.round.get("R1"), whitePlayerId: m.player.get("C"), blackPlayerId: null, result: "BYE" }),
    ]);
    // Nobody's e-mail or account travels.
    for (const w of writes.filter((x) => x.model === "player")) expect(w.data).toMatchObject({ email: null, userId: null, tournamentId: "C" });
  });

  it("players are written in starting order, every one before the first game", async () => {
    const { tx, writes } = fakeTx();
    await writeCopyRows(
      tx,
      source({
        players: [p("A", 1), p("B", 2)],
        roundsList: [{ id: "R1", tournamentId: "T", stageId: null, roundNumber: 1, koManualResolutions: null, pairings: [{ id: "g", roundId: "R1", whitePlayerId: "B", blackPlayerId: "A" }], teamPairings: [], excludedRounds: [] }],
      }),
      "C",
    );
    const order = writes.map((w) => w.model);
    expect(order.lastIndexOf("player")).toBeLessThan(order.indexOf("pairing"));
    expect(writes.filter((w) => w.model === "player").map((w) => (w.data as Rec).startingRank)).toEqual([1, 2]);
  });

  it("a knockout round's manual resolution names the copied player", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        players: [p("A", 1), p("B", 2)],
        roundsList: [{ id: "R1", tournamentId: "T", stageId: null, roundNumber: 1, koManualResolutions: [{ slotNumber: 1, winnerId: "B" }], pairings: [], teamPairings: [], excludedRounds: [] }],
      }),
      "C",
    );
    const round = writes.find((w) => w.model === "round")!.data as Rec;
    expect(round.koManualResolutions).toEqual([{ slotNumber: 1, winnerId: m.player.get("B") }]);
  });

  it("a team round: rosters, the match and its boards point at the copies; a team bye stays a bye", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        players: [p("a1", 1), p("b1", 2)],
        teams: [
          { id: "TA", tournamentId: "T", name: "A", startingRank: 1, active: true, members: [{ id: "m1", teamId: "TA", playerId: "a1", boardNumber: 1 }], penalties: [] },
          {
            id: "TB", tournamentId: "T", name: "B", startingRank: 2, active: false,
            members: [{ id: "m2", teamId: "TB", playerId: "b1", boardNumber: 1 }],
            // A point deduction (team leagues, review finding 14): copied, pointing at the copied team.
            penalties: [{ id: "pen1", tournamentId: "T", teamId: "TB", matchPoints: 2, boardPoints: 0, reason: "No-show", decidedOn: new Date("2026-11-02"), fromRound: 1, createdAt: new Date(), updatedAt: new Date() }],
          },
        ],
        roundsList: [
          {
            id: "R1", tournamentId: "T", stageId: null, roundNumber: 1, koManualResolutions: null, pairings: [], excludedRounds: [],
            teamPairings: [
              { id: "tp1", roundId: "R1", homeTeamId: "TA", awayTeamId: "TB", matchNumber: 1, boardPairings: [{ id: "bp1", teamPairingId: "tp1", boardNumber: 1, whitePlayerId: "a1", blackPlayerId: "b1", result: "DRAW", whiteIsHome: true }], lineups: [] },
              { id: "tp2", roundId: "R1", homeTeamId: "TB", awayTeamId: null, matchNumber: 2, boardPairings: [], lineups: [] },
            ],
          },
        ],
      }),
      "C",
    );
    const members = writes.find((w) => w.model === "teamMember")!.data as Rec[];
    expect(members.map((x) => [x.teamId, x.playerId])).toEqual([[m.team.get("TA"), m.player.get("a1")], [m.team.get("TB"), m.player.get("b1")]]);
    expect(writes.filter((w) => w.model === "team").map((w) => (w.data as Rec).active)).toEqual([true, false]);
    const tps = writes.filter((w) => w.model === "teamPairing").map((w) => w.data as Rec);
    expect(tps[1]).toMatchObject({ homeTeamId: m.team.get("TB"), awayTeamId: null, matchNumber: 2 });
    const boards = writes.find((w) => w.model === "boardPairing")!.data as Rec[];
    expect(boards[0]).toMatchObject({ teamPairingId: m.teamPairing.get("tp1"), whiteIsHome: true, result: "DRAW" });
    const penalties = writes.find((w) => w.model === "teamPenalty")!.data as Rec[];
    expect(penalties).toEqual([
      { tournamentId: "C", teamId: m.team.get("TB"), matchPoints: 2, boardPoints: 0, reason: "No-show", decidedOn: new Date("2026-11-02"), fromRound: 1 },
    ]);
  });

  it("a playoff stage pointing at a later stage gets its parent after every stage exists", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        stages: [
          { id: "S0", tournamentId: "T", index: 0, name: "Playoff", pairingSystem: "ROUND_ROBIN", parentStageId: "S1", transitionRule: null, groups: [], slots: [] },
          { id: "S1", tournamentId: "T", index: 1, name: "Main", pairingSystem: "SWISS", parentStageId: null, transitionRule: null, groups: [], slots: [] },
        ],
      }),
      "C",
    );
    const creates = writes.filter((w) => w.model === "stage" && w.op === "create");
    for (const c of creates) expect(c.data).not.toHaveProperty("parentStageId");
    const update = writes.find((w) => w.model === "stage" && w.op === "update")!;
    expect(update).toMatchObject({ where: { id: m.stage.get("S0") }, data: { parentStageId: m.stage.get("S1") } });
    expect(writes.findIndex((w) => w.op === "update")).toBeGreaterThan(writes.map((w) => w.op).lastIndexOf("create"));
  });

  it("a grouped stage: each slot lands in the copied group of its own stage", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        players: [p("A", 1), p("B", 2)],
        stages: [
          {
            id: "S0", tournamentId: "T", index: 0, name: "Gruppen", pairingSystem: "ROUND_ROBIN", parentStageId: null, transitionRule: null,
            groups: [{ id: "G1", stageId: "S0", index: 0, label: "A" }, { id: "G2", stageId: "S0", index: 1, label: "B" }],
            slots: [{ stageId: "S0", groupId: "G2", playerId: "A", teamId: null, seed: 1 }, { stageId: "S0", groupId: "G1", playerId: "B", teamId: null, seed: 2 }],
          },
        ],
      }),
      "C",
    );
    const slots = writes.find((w) => w.model === "stageSlot")!.data as Rec[];
    expect(slots.map((s) => [s.groupId, s.playerId])).toEqual([[m.stageGroup.get("G2"), m.player.get("A")], [m.stageGroup.get("G1"), m.player.get("B")]]);
  });

  it("a game naming a player who is not in the copied list stops the copy with CopyReferenceError", async () => {
    const { tx } = fakeTx();
    await expect(
      writeCopyRows(
        tx,
        source({
          players: [p("A", 1)],
          roundsList: [{ id: "R1", tournamentId: "T", stageId: null, roundNumber: 1, koManualResolutions: null, pairings: [{ id: "g", roundId: "R1", whitePlayerId: "A", blackPlayerId: "MOVED_AWAY" }], teamPairings: [], excludedRounds: [] }],
        }),
        "C",
      ),
    ).rejects.toBeInstanceOf(CopyReferenceError);
  });

  it("announced byes of a round are copied to the copied round and player", async () => {
    const { tx, writes } = fakeTx();
    const m = await writeCopyRows(
      tx,
      source({
        players: [p("A", 1)],
        roundsList: [{ id: "R2", tournamentId: "T", stageId: null, roundNumber: 2, koManualResolutions: null, pairings: [], teamPairings: [], excludedRounds: [{ id: "e", roundId: "R2", playerId: "A", status: "APPROVED", requestedBy: "ARBITER", requestedAt: null, note: null }] }],
      }),
      "C",
    );
    const ex = writes.find((w) => w.model === "excludedRound")!.data as Rec[];
    expect(ex).toEqual([expect.objectContaining({ roundId: m.round.get("R2"), playerId: m.player.get("A"), status: "APPROVED", requestedBy: "ARBITER" })]);
  });
});
