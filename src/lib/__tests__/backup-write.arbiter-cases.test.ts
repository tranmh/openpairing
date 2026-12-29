/**
 * Arbiter cases for the restore / import writer (src/lib/backup-write.ts),
 * the column tables behind it (src/lib/backup-fields.ts) and whose backup it
 * is (src/lib/backup-target.ts): references by stable keys, ghosts dropped
 * and never mis-linked, older files restoring with the defaults, the
 * user-link rule, RESTORE_OTHER_TOURNAMENT, the write order and batching.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import {
  BACKUP_MODELS,
  PLAYER_BACKUP_FIELDS,
  ROUND_BACKUP_FIELDS,
  TOURNAMENT_BACKUP_FIELDS,
  exportColumns,
  importColumns,
} from "../backup-fields";
import {
  BACKUP_WRITE_ORDER,
  backupReferenceKeys,
  heldClaimCodes,
  existingUserIds,
  exportResolutions,
  planBackupRows,
  writeBackupRows,
  type BackupRowPlan,
} from "../backup-write";
import { backupSourceId, isOwnBackup, restoreOtherTournamentBlock } from "../backup-target";
import { TOURNAMENT_CHILD_MODELS } from "../backup";
import { ambiguousReferenceKeys, backupSchema } from "../validations/backup";

type Rec = Record<string, unknown>;

const SAME = { sameTournament: true, existingUserIds: new Set<string>() };
const OTHER = { sameTournament: false, existingUserIds: new Set<string>() };

function plan(data: Rec, ctx: { sameTournament: boolean; existingUserIds: Set<string> } = SAME): BackupRowPlan {
  let n = 0;
  return planBackupRows("T", data, ctx, () => `id${++n}`);
}

const players = (...ranks: number[]) => ranks.map((r) => ({ startingRank: r, name: `P${r}` }));
const idOf = (p: BackupRowPlan, rank: number) => p.player.find((x) => x.startingRank === rank)!.id;

// ─── Players and references by rank ──────────────────────────────────────────

describe("planBackupRows: players and references", () => {
  it("an empty backup (no sections at all) plans nothing and does not crash", () => {
    const p = plan({});
    for (const model of BACKUP_WRITE_ORDER) expect(p[model]).toEqual([]);
    expect(p.tournament.rrHostPlayerId).toBeNull();
  });

  it("a section that is not an array (a corrupted file) is treated as empty", () => {
    const p = plan({ players: "oops", rounds: { 1: {} }, teams: null });
    expect(p.player).toEqual([]);
    expect(p.round).toEqual([]);
    expect(p.team).toEqual([]);
  });

  it("every player gets a fresh id and the target tournament; no id from the file is reused", () => {
    const p = plan({ players: [{ startingRank: 1, name: "A", id: "OLD", tournamentId: "OLDT" }] });
    expect(p.player[0].id).toBe("id1");
    expect(p.player[0].tournamentId).toBe("T");
  });

  it("a game's players are found by starting rank, whatever the order of the players in the file", () => {
    const p = plan({
      players: players(3, 1, 2),
      rounds: [{ roundNumber: 1, status: "COMPLETED", pairings: [{ boardNumber: 1, whitePlayerRank: 2, blackPlayerRank: 3, result: "DRAW" }] }],
    });
    expect(p.pairing[0]).toMatchObject({ whitePlayerId: idOf(p, 2), blackPlayerId: idOf(p, 3) });
  });

  // D2 / item B7: the TRF export tells a late entrant's credited missed round
  // (F) from the pairing-allocated bye (U) by comparing the player's and the
  // pairing's createdAt; both survive a restore.
  it("a game keeps its createdAt (as the player does); an older file without it gets the column default", () => {
    const p = plan({
      players: [{ startingRank: 1, name: "A", createdAt: "2026-05-02T10:00:00.000Z" }, { startingRank: 2, name: "B" }],
      rounds: [
        {
          roundNumber: 1,
          status: "COMPLETED",
          pairings: [
            { boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: null, result: "BYE", createdAt: "2026-05-01T09:00:00.000Z" },
            { boardNumber: 2, whitePlayerRank: 2, blackPlayerRank: null, result: "BYE" },
          ],
        },
      ],
    });
    expect(p.player[0].createdAt).toBe("2026-05-02T10:00:00.000Z");
    expect(p.pairing[0].createdAt).toBe("2026-05-01T09:00:00.000Z");
    expect(p.pairing[1]).not.toHaveProperty("createdAt");
  });

  it("a game whose white player is missing from the file is dropped (never pointed at a wrong player)", () => {
    const p = plan({
      players: players(1, 2),
      rounds: [{ roundNumber: 1, pairings: [{ boardNumber: 1, whitePlayerRank: 9, blackPlayerRank: 2, result: "WHITE_WIN" }, { boardNumber: 2, whitePlayerRank: 0, blackPlayerRank: 1, result: "DRAW" }] }],
    });
    expect(p.pairing).toEqual([]);
  });

  it("a game whose black player is missing becomes a game without black (as a bye row)", () => {
    const p = plan({ players: players(1), rounds: [{ roundNumber: 1, pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 7, result: "WHITE_WIN" }] }] });
    expect(p.pairing[0].blackPlayerId).toBeNull();
  });

  it("a rank written as a string (\"1\") matches nobody", () => {
    const p = plan({ players: players(1, 2), rounds: [{ roundNumber: 1, pairings: [{ boardNumber: 1, whitePlayerRank: "1", blackPlayerRank: 2, result: "DRAW" }] }] });
    expect(p.pairing).toEqual([]);
  });

  it("the round-robin host is the player of the written rank; a ghost host is no host", () => {
    expect(plan({ tournament: { rrHostPlayerRank: 2 }, players: players(1, 2) }).tournament.rrHostPlayerId).toBe("id2");
    expect(plan({ tournament: { rrHostPlayerRank: 5 }, players: players(1, 2) }).tournament.rrHostPlayerId).toBeNull();
    expect(plan({ tournament: { rrHostPlayerRank: null }, players: players(1, 2) }).tournament.rrHostPlayerId).toBeNull();
  });

  it("a player's subgroup by name; an unknown name leaves the player without one", () => {
    const p = plan({
      subgroups: [{ name: "U12" }],
      players: [{ startingRank: 1, name: "A", subgroupName: "U12" }, { startingRank: 2, name: "B", subgroupName: "U99" }],
    });
    expect(p.player[0].subgroupId).toBe(p.subgroup[0].id);
    expect(p.player[1]).not.toHaveProperty("subgroupId");
  });

  it("two subgroups with the same name are written once (the name is unique per tournament)", () => {
    const p = plan({ subgroups: [{ name: "U12" }, { name: "U12" }, { name: 5 }] });
    expect(p.subgroup).toHaveLength(1);
  });

  it("a forbidden pair loses nothing when both players are there and is dropped when one is missing", () => {
    const p = plan({ players: players(1, 2, 3), forbiddenPairs: [{ player1Rank: 1, player2Rank: 3 }, { player1Rank: 2, player2Rank: 0 }] });
    expect(p.forbiddenPair).toEqual([{ id: expect.any(String), tournamentId: "T", player1Id: idOf(p, 1), player2Id: idOf(p, 3) }]);
  });

  it("a check-in of a ghost player is dropped; an announced bye of a ghost player too", () => {
    const p = plan({
      players: players(1),
      checkIns: [{ playerRank: 1, method: "QR" }, { playerRank: null, method: "QR" }, { playerRank: 4, method: "ARBITER" }],
      rounds: [{ roundNumber: 1, pairings: [], excludedRounds: [{ playerRank: 1 }, { playerRank: 3 }] }],
    });
    expect(p.checkIn).toHaveLength(1);
    expect(p.excludedRound).toHaveLength(1);
  });

  it("a pending registration (no player yet) is kept with no player", () => {
    const p = plan({ players: players(1), registrations: [{ email: "x@y.de", status: "PENDING", playerData: { name: "X" } }] });
    expect(p.registration[0]).toMatchObject({ email: "x@y.de", status: "PENDING", playerId: null });
  });

  // Decision D7-1: never lose games. A new backup of a tournament with two
  // players of one starting rank writes a `refRank` per player and every
  // reference with it; an older backup without it is refused (backupSchema).
  it("two players with the same starting rank keep their own games when the backup carries refRank", () => {
    const p = plan({
      players: [
        { startingRank: 1, refRank: 1, name: "Anna" },
        { startingRank: 1, refRank: 2, name: "Ben" },
        { startingRank: 2, refRank: 3, name: "Cara" },
      ],
      rounds: [{
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 3, result: "WHITE_WIN" },
          { boardNumber: 2, whitePlayerRank: 2, blackPlayerRank: null, result: "BYE" },
        ],
      }],
      forbiddenPairs: [{ player1Rank: 2, player2Rank: 3 }],
    });
    const id = (name: string) => p.player.find((x) => x.name === name)!.id;
    expect(p.player.map((x) => x.startingRank)).toEqual([1, 1, 2]);
    expect(p.player[0]).not.toHaveProperty("refRank");
    expect(p.pairing[0]).toMatchObject({ whitePlayerId: id("Anna"), blackPlayerId: id("Cara") });
    expect(p.pairing[1]).toMatchObject({ whitePlayerId: id("Ben"), blackPlayerId: null });
    expect(p.forbiddenPair[0]).toMatchObject({ player1Id: id("Ben"), player2Id: id("Cara") });
  });

  it("teams with one starting rank keep their own rosters and matches through refRank", () => {
    const p = plan({
      players: players(1, 2),
      teams: [
        { startingRank: 1, refRank: 1, name: "SK A", members: [{ boardNumber: 1, playerRank: 1 }] },
        { startingRank: 1, refRank: 2, name: "SK B", members: [{ boardNumber: 1, playerRank: 2 }] },
      ],
      rounds: [{ roundNumber: 1, pairings: [], teamPairings: [{ homeTeamRank: 2, awayTeamRank: 1, boardPairings: [] }] }],
    });
    const team = (name: string) => p.team.find((x) => x.name === name)!.id;
    expect(p.teamMember.map((m) => [m.teamId, m.playerId])).toEqual([[team("SK A"), idOf(p, 1)], [team("SK B"), idOf(p, 2)]]);
    expect(p.teamPairing[0]).toMatchObject({ homeTeamId: team("SK B"), awayTeamId: team("SK A") });
  });

  it("a claim code another tournament's player holds now is left empty (no unique-violation 500); the others come back", () => {
    const p = planBackupRows(
      "T",
      { players: [{ startingRank: 1, name: "A", claimCode: "HELD" }, { startingRank: 2, name: "B", claimCode: "FREE" }] },
      { sameTournament: true, existingUserIds: new Set(), heldClaimCodes: new Set(["HELD"]) },
      () => "x",
    );
    expect(p.player.map((x) => x.claimCode)).toEqual([null, "FREE"]);
  });
});

// ─── Teams ───────────────────────────────────────────────────────────────────

describe("planBackupRows: teams", () => {
  const teams = [
    { startingRank: 1, name: "SK A", members: [{ boardNumber: 1, playerRank: 1 }, { boardNumber: 2, playerRank: 2 }] },
    { startingRank: 2, name: "SK B", members: [{ boardNumber: 1, playerRank: 3 }, { boardNumber: 2, playerRank: 99 }] },
  ];

  it("a roster entry of a ghost player is dropped; the team and the other members stay", () => {
    const p = plan({ players: players(1, 2, 3), teams });
    expect(p.team).toHaveLength(2);
    expect(p.teamMember.map((m) => m.boardNumber)).toEqual([1, 2, 1]);
  });

  it("a team match without its home team is dropped together with its boards", () => {
    const p = plan({
      players: players(1, 2, 3),
      teams,
      rounds: [{ roundNumber: 1, pairings: [], teamPairings: [{ homeTeamRank: 7, awayTeamRank: 2, boardPairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 3, result: "DRAW" }] }] }],
    });
    expect(p.teamPairing).toEqual([]);
    expect(p.boardPairing).toEqual([]);
  });

  it("a team match whose away team is missing becomes a team bye", () => {
    const p = plan({ players: players(1), teams, rounds: [{ roundNumber: 1, pairings: [], teamPairings: [{ homeTeamRank: 1, awayTeamRank: 5 }] }] });
    expect(p.teamPairing[0].awayTeamId).toBeNull();
  });

  it("a stored match number wins over the order in the file", () => {
    const p = plan({
      players: players(1),
      teams,
      rounds: [{ roundNumber: 1, pairings: [], teamPairings: [{ homeTeamRank: 1, awayTeamRank: 2, matchNumber: 2 }, { homeTeamRank: 2, awayTeamRank: 1, matchNumber: 1 }] }],
    });
    expect(p.teamPairing.map((tp) => tp.matchNumber)).toEqual([2, 1]);
  });

  it("each board belongs to its own match (boards of two matches are not mixed)", () => {
    const p = plan({
      players: players(1, 2, 3),
      teams,
      rounds: [
        {
          roundNumber: 1,
          pairings: [],
          teamPairings: [
            { homeTeamRank: 1, awayTeamRank: 2, boardPairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 3, result: "DRAW" }] },
            { homeTeamRank: 2, awayTeamRank: 1, boardPairings: [{ boardNumber: 1, whitePlayerRank: 3, blackPlayerRank: 2, result: "BLACK_WIN" }] },
          ],
        },
      ],
    });
    expect(p.boardPairing.map((b) => [b.teamPairingId, b.result])).toEqual([
      [p.teamPairing[0].id, "DRAW"],
      [p.teamPairing[1].id, "BLACK_WIN"],
    ]);
  });

  it("a team registration of another tournament's backup loses only the registrant's account link", () => {
    const data = { teams, teamRegistrations: [{ email: "c@d.de", status: "APPROVED", teamData: { name: "SK A", _userId: "U1", captain: "X" }, teamRank: 1 }] };
    expect(plan(data, OTHER).teamRegistration[0]).toMatchObject({ teamData: { name: "SK A", captain: "X" }, teamId: "id1" });
    expect(plan(data, SAME).teamRegistration[0].teamData).toEqual({ name: "SK A", _userId: "U1", captain: "X" });
  });

  it("a registration envelope that is not an object (null, a string) is kept as it is", () => {
    const p = plan({ registrations: [{ email: "a", status: "PENDING", playerData: null }, { email: "b", status: "PENDING", playerData: "raw" }] }, OTHER);
    expect(p.registration.map((r) => r.playerData)).toEqual([null, "raw"]);
  });
});

// ─── Stages ──────────────────────────────────────────────────────────────────

describe("planBackupRows: the stage pipeline", () => {
  it("stages are written in index order even when the file lists them out of order", () => {
    const p = plan({ stages: [{ index: 2, name: "C" }, { index: 0, name: "A" }, { index: 1, name: "B" }] });
    expect(p.stage.map((s) => s.name)).toEqual(["A", "B", "C"]);
  });

  it("a playoff mini-stage may name a later stage as its parent", () => {
    const p = plan({ stages: [{ index: 0, name: "A", parentStageIndex: 1, isPlayoff: true }, { index: 1, name: "B" }] });
    expect(p.stage[0].parentStageId).toBe(p.stage[1].id);
  });

  it("a parent index that names no stage is dropped (null), not left dangling", () => {
    const p = plan({ stages: [{ index: 0, name: "A", parentStageIndex: 4 }] });
    expect(p.stage[0].parentStageId).toBeNull();
  });

  it("a stage written with config null gets {} (the column is NOT NULL); a missing transition rule stays absent", () => {
    const p = plan({ stages: [{ index: 0, name: "A", config: null }] });
    expect(p.stage[0].config).toEqual({});
    expect(p.stage[0]).not.toHaveProperty("transitionRule");
  });

  it("a transition rule null is written as SQL NULL (Prisma.DbNull), not JSON null", () => {
    const p = plan({ stages: [{ index: 0, name: "A", transitionRule: null }] });
    expect(p.stage[0].transitionRule).toBe(Prisma.DbNull);
  });

  it("a slot's group is looked up within its own stage (group 0 of stage 1 is not group 0 of stage 0)", () => {
    const p = plan({
      players: players(1, 2),
      stages: [
        { index: 0, name: "A", groups: [{ index: 0, label: "A0" }], slots: [{ seed: 1, playerRank: 1, groupIndex: 0 }] },
        { index: 1, name: "B", groups: [{ index: 0, label: "B0" }], slots: [{ seed: 1, playerRank: 2, groupIndex: 0 }] },
      ],
    });
    const groupLabel = new Map(p.stageGroup.map((g) => [g.id, g.label]));
    expect(p.stageSlot.map((s) => groupLabel.get(s.groupId as string))).toEqual(["A0", "B0"]);
  });

  it("a slot naming a group that does not exist keeps its entrant, without a group", () => {
    const p = plan({ players: players(1), stages: [{ index: 0, name: "A", slots: [{ seed: 1, playerRank: 1, groupIndex: 3 }] }] });
    expect(p.stageSlot[0]).toMatchObject({ playerId: "id1", groupId: null });
  });

  it("a round whose stage index names no stage is written without a stage (the self-heal stamps it)", () => {
    const p = plan({ stages: [{ index: 0, name: "A" }], rounds: [{ roundNumber: 1, pairings: [], stageIndex: 3 }] });
    expect(p.round[0].stageId).toBeNull();
  });
});

// ─── Knockout resolutions ────────────────────────────────────────────────────

describe("knockout resolutions (export ↔ restore)", () => {
  const ranks = new Map([["P1", 1], ["P2", 2]]);
  const teamRanks = new Map([["TM1", 1]]);

  it.each([
    ["null", null, null],
    ["undefined", undefined, null],
    ["an object (legacy map)", { "slot-1": "P1" }, { "slot-1": "P1" }],
  ])("exportResolutions of %s", (_label, raw, expected) => {
    expect(exportResolutions(raw, ranks, teamRanks)).toEqual(expected);
  });

  it("a winner who is both unknown as player and team keeps the raw id", () => {
    expect(exportResolutions([{ slotNumber: 1, winnerId: "GONE" }], ranks, teamRanks)).toEqual([{ slotNumber: 1, winnerId: "GONE" }]);
  });

  it("non-object entries and entries without a winner pass through", () => {
    expect(exportResolutions([null, 3, { slotNumber: 2 }], ranks, teamRanks)).toEqual([null, 3, { slotNumber: 2 }]);
  });

  it("player and team winners in one round are written by their own rank kind", () => {
    expect(exportResolutions([{ slotNumber: 1, winnerId: "P2" }, { slotNumber: 2, winnerId: "TM1" }], ranks, teamRanks)).toEqual([
      { slotNumber: 1, winnerPlayerRank: 2 },
      { slotNumber: 2, winnerTeamRank: 1 },
    ]);
  });

  it("restore: a resolution naming a missing player is dropped, the others kept in order", () => {
    const p = plan({
      players: players(1, 2),
      rounds: [{ roundNumber: 1, pairings: [], koManualResolutions: [{ slotNumber: 1, winnerPlayerRank: 2 }, { slotNumber: 2, winnerPlayerRank: 9 }, { slotNumber: 3, winnerPlayerRank: 1 }] }],
    });
    expect(p.round[0].koManualResolutions).toEqual([{ slotNumber: 1, winnerId: "id2" }, { slotNumber: 3, winnerId: "id1" }]);
  });

  it("restore: an empty resolution list stays an empty list (not SQL NULL)", () => {
    const p = plan({ rounds: [{ roundNumber: 1, pairings: [], koManualResolutions: [] }] });
    expect(p.round[0].koManualResolutions).toEqual([]);
  });

  it("restore: a team winner by rank points at the restored team", () => {
    const p = plan({ teams: [{ startingRank: 4, name: "X", members: [] }], rounds: [{ roundNumber: 1, pairings: [], koManualResolutions: [{ slotNumber: 1, winnerTeamRank: 4 }] }] });
    expect(p.round[0].koManualResolutions).toEqual([{ slotNumber: 1, winnerId: p.team[0].id }]);
  });
});

// ─── Column tables ───────────────────────────────────────────────────────────

describe("exportColumns / importColumns", () => {
  it("export writes only carried columns: no ids, no timestamps the database makes, no parent ids", () => {
    const out = exportColumns({ id: "R", roundNumber: 2, status: "PAIRED", tournamentId: "T", stageId: "S", createdAt: "x", updatedAt: "y" }, ROUND_BACKUP_FIELDS);
    expect(out).toEqual({ roundNumber: 2, status: "PAIRED" });
  });

  it("export keeps null and false values (a withdrawn player's active:false, an empty e-mail)", () => {
    expect(exportColumns({ active: false, email: null, startingRank: 0 }, PLAYER_BACKUP_FIELDS)).toEqual({ active: false, email: null, startingRank: 0 });
  });

  it("export writes the claim code and profile link (sameTournament columns travel in the file)", () => {
    expect(exportColumns({ userId: "U", claimCode: "C" }, PLAYER_BACKUP_FIELDS)).toEqual({ userId: "U", claimCode: "C" });
  });

  it("import onto another tournament drops sameTournament columns but keeps the e-mail", () => {
    expect(importColumns({ userId: "U", claimCode: "C", email: "a@b" }, PLAYER_BACKUP_FIELDS, { sameTournament: false })).toEqual({ email: "a@b" });
  });

  it("import ignores keys the table does not know (an id or a future column of the file)", () => {
    expect(importColumns({ id: "X", futureColumn: 1, name: "A" }, PLAYER_BACKUP_FIELDS, { sameTournament: true })).toEqual({ name: "A" });
  });

  it("import of a carried JSON column null writes SQL NULL; a carried scalar null stays null", () => {
    const out = importColumns({ registeredBy: null, email: null }, PLAYER_BACKUP_FIELDS, { sameTournament: true });
    expect(out.registeredBy).toBe(Prisma.DbNull);
    expect(out.email).toBeNull();
  });

  it("the Tournament's identity column is written to the file only to name the source, never as a carried value", () => {
    expect(TOURNAMENT_BACKUP_FIELDS.id.kind).toBe("fresh");
    expect(TOURNAMENT_BACKUP_FIELDS.fideMode.kind).toBe("target");
    expect(TOURNAMENT_BACKUP_FIELDS.createdById.kind).toBe("target");
  });

  it("secrets never travel: magic-link tokens are not carried, the registration token is the target's", () => {
    expect(BACKUP_MODELS.MagicLinkToken).toHaveProperty("notCarried");
    expect(TOURNAMENT_BACKUP_FIELDS.registrationToken.kind).toBe("target");
  });
});

// ─── The user-link rule ──────────────────────────────────────────────────────

describe("the user-link rule (profile links)", () => {
  const data = { players: [{ startingRank: 1, name: "A", userId: "U1", claimCode: "C1" }, { startingRank: 2, name: "B", userId: "U2" }, { startingRank: 3, name: "C", userId: null }] };

  it("same tournament: a link to an existing user comes back, a deleted user's link is cleared", () => {
    const p = plan(data, { sameTournament: true, existingUserIds: new Set(["U1"]) });
    expect(p.player.map((x) => x.userId)).toEqual(["U1", null, null]);
    expect(p.player[0].claimCode).toBe("C1");
  });

  it("another tournament: no player keeps a link even if the user exists on this server", () => {
    const p = plan(data, { sameTournament: false, existingUserIds: new Set(["U1", "U2"]) });
    for (const x of p.player) expect(x).not.toHaveProperty("userId");
  });

  it("existingUserIds asks the database only once, with each user once, and only for the same tournament", async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: "U1" }]);
    const ids = await existingUserIds({ user: { findMany } }, { players: [{ userId: "U1" }, { userId: "U1" }, { userId: "U2" }, { userId: null }, {}] }, true);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0].where.id.in).toEqual(["U1", "U2"]);
    expect([...ids]).toEqual(["U1"]);
    findMany.mockClear();
    expect([...(await existingUserIds({ user: { findMany } }, data, false))]).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("no linked player → no query at all", async () => {
    const findMany = vi.fn();
    await existingUserIds({ user: { findMany } }, { players: players(1, 2) }, true);
    expect(findMany).not.toHaveBeenCalled();
  });
});

// ─── Whose backup it is ──────────────────────────────────────────────────────

describe("whose backup it is (RESTORE_OTHER_TOURNAMENT)", () => {
  const target = { id: "T1", name: "Open 2026", type: "SWISS", dateFrom: new Date("2026-05-01T00:00:00.000Z") };

  it.each([
    ["a missing id", {}, null],
    ["an empty id", { id: "" }, null],
    ["a numeric id", { id: 5 }, null],
    ["a real id", { id: "T9" }, "T9"],
  ])("backupSourceId with %s", (_label, t, expected) => {
    expect(backupSourceId(t)).toBe(expected);
  });

  it.each([
    ["its own id", { id: "T1", name: "Other", type: "KNOCKOUT" }, false, true],
    ["its own id, stored", { id: "T1" }, true, true],
    ["another id, same name and type", { id: "T2", name: "Open 2026", type: "SWISS" }, false, false],
    ["another id, stored on this tournament", { id: "T2" }, true, false],
    ["older backup, stored on this tournament", { name: "Anything" }, true, true],
    // Decision D7-2: name and type alone are no proof; an older upload is own only with the start date too.
    ["older upload, same name and type, no start date", { name: "Open 2026", type: "SWISS" }, false, false],
    ["older upload, same name, type and start date", { name: "Open 2026", type: "SWISS", dateFrom: "2026-05-01T00:00:00.000Z" }, false, true],
    ["older upload, same name and type, last year's start date", { name: "Open 2026", type: "SWISS", dateFrom: "2025-05-01T00:00:00.000Z" }, false, false],
    ["older upload, same name, other type", { name: "Open 2026", type: "ROUND_ROBIN" }, false, false],
    ["older upload, name differs only in case", { name: "open 2026", type: "SWISS" }, false, false],
    ["older upload, name with a trailing space", { name: "Open 2026 ", type: "SWISS" }, false, false],
  ])("%s → own: %s", (_label, backupTournament, stored, expected) => {
    expect(isOwnBackup(target, backupTournament, { stored })).toBe(expected);
  });

  it("the block names both tournaments with their sizes", () => {
    const block = restoreOtherTournamentBlock(
      { ...target, players: 40, rounds: 3 },
      { tournament: { id: "X", name: "Jugend-EM", type: "ROUND_ROBIN" }, players: [{}, {}, {}], rounds: [{}] },
      { stored: false },
    );
    expect(block).toEqual({
      code: "RESTORE_OTHER_TOURNAMENT",
      error: { ns: "tournamentApi", key: "restoreOtherTournament" },
      params: { name: "Open 2026", type: "SWISS", players: 40, rounds: 3, backupName: "Jugend-EM", backupType: "ROUND_ROBIN", backupPlayers: 3, backupRounds: 1 },
    });
  });

  it("a backup without name, type, players or rounds still yields a readable block (empty texts, zero counts)", () => {
    const block = restoreOtherTournamentBlock({ ...target, players: 0, rounds: 0 }, { tournament: { id: "X" } }, { stored: false });
    expect(block?.params).toMatchObject({ backupName: "", backupType: "", backupPlayers: 0, backupRounds: 0 });
  });

  it("the tournament's own backup: no block", () => {
    expect(restoreOtherTournamentBlock({ ...target, players: 1, rounds: 1 }, { tournament: { id: "T1" } }, { stored: false })).toBeNull();
  });
});

// ─── Write order and batching ────────────────────────────────────────────────

describe("writeBackupRows", () => {
  function recorder() {
    const calls: Array<[string, number]> = [];
    const tx = Object.fromEntries(
      BACKUP_WRITE_ORDER.map((m) => [m, { createMany: vi.fn(async (args: { data: unknown[] }) => void calls.push([m, args.data.length])) }]),
    );
    return { tx: tx as never, calls };
  }

  it("an empty plan writes nothing", async () => {
    const { tx, calls } = recorder();
    await writeBackupRows(tx, plan({}));
    expect(calls).toEqual([]);
  });

  it("a 500-player tournament (the maximum) is one statement; 501 players are two (500 + 1)", async () => {
    for (const [n, expected] of [[500, [500]], [501, [500, 1]]] as const) {
      const { tx, calls } = recorder();
      await writeBackupRows(tx, plan({ players: Array.from({ length: n }, (_, i) => ({ startingRank: i + 1, name: `P${i + 1}` })) }));
      expect(calls.map(([, k]) => k)).toEqual(expected);
    }
  });

  it("players before games, rounds before games, teams before rosters, stages before slots", async () => {
    const { tx, calls } = recorder();
    await writeBackupRows(
      tx,
      plan({
        players: players(1, 2),
        teams: [{ startingRank: 1, name: "A", members: [{ boardNumber: 1, playerRank: 1 }] }],
        stages: [{ index: 0, name: "S", slots: [{ seed: 1, teamRank: 1 }] }],
        rounds: [{ roundNumber: 1, pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "DRAW" }] }],
      }),
    );
    const order = calls.map(([m]) => m);
    const before = (a: string, b: string) => expect(order.indexOf(a)).toBeLessThan(order.indexOf(b));
    before("player", "pairing");
    before("round", "pairing");
    before("team", "teamMember");
    before("stage", "stageSlot");
    before("stage", "round");
  });

  it("the restore deletes rounds before players and stages after rounds (the delete order mirrors the write order)", () => {
    const del = [...TOURNAMENT_CHILD_MODELS] as string[];
    expect(del.indexOf("round")).toBeLessThan(del.indexOf("player"));
    expect(del.indexOf("round")).toBeLessThan(del.indexOf("stage"));
    expect(del.indexOf("teamRegistration")).toBeLessThan(del.indexOf("team"));
  });

  it("a failing statement stops the write (the transaction rolls everything back)", async () => {
    const { tx } = recorder();
    (tx as unknown as Record<string, { createMany: ReturnType<typeof vi.fn> }>).player.createMany.mockRejectedValueOnce(new Error("FK"));
    await expect(writeBackupRows(tx, plan({ players: players(1), rounds: [{ roundNumber: 1, pairings: [] }] }))).rejects.toThrow("FK");
    expect((tx as unknown as Record<string, { createMany: ReturnType<typeof vi.fn> }>).round.createMany).not.toHaveBeenCalled();
  });
});

// Decision D7-1: the reference keys of the backup file.
describe("backup reference keys (two players of one starting rank)", () => {
  const rows = (...ranks: number[]) => ranks.map((r, i) => ({ id: `p${i}`, startingRank: r }));

  it("unique starting ranks: the rank is the key and no refRank is written (the file stays as before)", () => {
    const keys = backupReferenceKeys(rows(3, 1, 2));
    expect([...keys.idToKey.entries()]).toEqual([["p0", 3], ["p1", 1], ["p2", 2]]);
    expect([0, 1, 2].map(keys.refRankOf)).toEqual([undefined, undefined, undefined]);
  });

  it("a duplicate rank: every row gets its own 1-based refRank, and references use it", () => {
    const keys = backupReferenceKeys(rows(1, 1, 2));
    expect([...keys.idToKey.values()]).toEqual([1, 2, 3]);
    expect([0, 1, 2].map(keys.refRankOf)).toEqual([1, 2, 3]);
  });

  it("no rows: nothing to key", () => {
    expect(backupReferenceKeys([]).idToKey.size).toBe(0);
  });

  it.each([
    ["unique ranks", [{ startingRank: 1 }, { startingRank: 2 }], []],
    ["a duplicate rank, older file", [{ startingRank: 1 }, { startingRank: 1 }, { startingRank: 2 }, { startingRank: 2 }], [1, 2]],
    ["a duplicate rank with refRank", [{ startingRank: 1, refRank: 1 }, { startingRank: 1, refRank: 2 }], []],
    ["refRank colliding", [{ startingRank: 1, refRank: 5 }, { startingRank: 2, refRank: 5 }], [5]],
  ])("ambiguousReferenceKeys: %s", (_l, list, expected) => {
    expect(ambiguousReferenceKeys(list)).toEqual(expected);
  });

  const file = (players: Rec[], teams?: Rec[]) => ({
    version: "1.1",
    exportedAt: "2026-12-01T00:00:00.000Z",
    tournament: { name: "Open", type: "SWISS", status: "IN_PROGRESS", timeControlType: "STANDARD", rounds: 5, ratedFide: false, ratedNational: false, pointsForBye: 1 },
    players,
    ...(teams ? { teams } : {}),
  });

  it("an older backup with two players of one starting rank is refused with an explained issue", () => {
    const res = backupSchema.safeParse(file([{ startingRank: 1, name: "A" }, { startingRank: 1, name: "B" }]));
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].message).toContain("share starting rank 1");
  });

  it("two teams of one starting rank in an older backup are refused too", () => {
    const res = backupSchema.safeParse(file([], [{ startingRank: 2, name: "X", members: [] }, { startingRank: 2, name: "Y", members: [] }]));
    expect(res.success).toBe(false);
  });

  it("the same players written with refRank pass", () => {
    expect(backupSchema.safeParse(file([{ startingRank: 1, refRank: 1, name: "A" }, { startingRank: 1, refRank: 2, name: "B" }])).success).toBe(true);
  });
});

describe("heldClaimCodes", () => {
  const tx = (held: string[]) => ({
    player: {
      findMany: vi.fn(async ({ where }: { where: { claimCode: { in: string[] } } }) =>
        where.claimCode.in.filter((c) => held.includes(c)).map((claimCode) => ({ claimCode })),
      ),
    },
  });

  it("another tournament's backup reads nothing (no claim code is restored)", async () => {
    const t = tx(["A"]);
    expect(await heldClaimCodes(t, { players: [{ claimCode: "A" }] }, false)).toEqual(new Set());
    expect(t.player.findMany).not.toHaveBeenCalled();
  });

  it("the own backup: the codes still held elsewhere", async () => {
    const t = tx(["A"]);
    expect(await heldClaimCodes(t, { players: [{ claimCode: "A" }, { claimCode: "B" }, { claimCode: null }, { claimCode: "A" }] }, true)).toEqual(new Set(["A"]));
    expect(t.player.findMany).toHaveBeenCalledWith({ where: { claimCode: { in: ["A", "B"] } }, select: { claimCode: true } });
  });

  it("no claim codes in the file: no read", async () => {
    const t = tx([]);
    expect(await heldClaimCodes(t, { players: [{ name: "x" }] }, true)).toEqual(new Set());
    expect(t.player.findMany).not.toHaveBeenCalled();
  });
});
