/**
 * Backup → restore → backup loses nothing, for each of the seven tournament
 * types (the arbiter's undo of last resort).
 *
 * For every type a small, realistic tournament in the middle of play is
 * exported with `buildBackupJson`, sent through JSON (as the file does),
 * validated with `backupSchema`, planned back with `planBackupRows` (the
 * restore writer's rows) and rebuilt into the database shape. A second
 * export of the rebuilt tournament must equal the first one (except the
 * export time and the tournament's own id), and the games, byes, withdrawals,
 * stage pipelines and knockout resolutions must be the arbiter's.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";

vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique: vi.fn() } } }));

import { db } from "@/lib/db";
import { buildBackupJson, buildTournamentData } from "../backup";
import { planBackupRows, type BackupRowPlan } from "../backup-write";
import { backupSchema } from "../validations/backup";
import { TOURNAMENT_TYPES } from "../tournament-types";
import type { TournamentType as TournamentTypeValue } from "@/generated/prisma/client";

type Row = Record<string, unknown>;

// ─── Fixture builders (database shape, as Prisma's include returns it) ───────

const T0 = "2026-03-01T09:00:00.000Z";

function tournamentRow(type: string, over: Row = {}): Row {
  const settings = buildTournamentData({
    name: `Stadtmeisterschaft ${type}`,
    type,
    status: "IN_PROGRESS",
    rounds: 5,
    ratedFide: true,
    ratedNational: true,
    pointsForBye: 1,
    // Non-default settings an arbiter chose: they must come back.
    pairingEngine: "JAVAFO",
    timeControlType: "RAPID",
    timeControl: "15+5",
    boardCount: 2,
    dateFrom: "2026-03-01T00:00:00.000Z",
    dateTo: "2026-03-02T00:00:00.000Z",
    location: "Göppingen",
    accelerationType: "BAKU",
    pointsForRequestedBye: 0.5,
    chiefArbiter: "Jürgen Weiß",
  });
  return {
    ...settings,
    id: "SRC",
    isTestCopy: false,
    rrHostPlayerId: null,
    koTotalRounds: null,
    chess960Sp: null,
    subgroups: [],
    players: [],
    teams: [],
    stages: [],
    roundsList: [],
    tiebreakConfigs: [],
    categoryConfigs: [],
    roundSchedules: [],
    reportLayouts: [],
    forbiddenPairs: [],
    prizeConfigs: [],
    registrations: [],
    teamRegistrations: [],
    checkIns: [],
    ...over,
  };
}

function player(rank: number, over: Row = {}): Row {
  return {
    id: `P${rank}`,
    startingRank: rank,
    name: `Spieler ${rank}`,
    email: `p${rank}@example.org`,
    title: null,
    ratingNational: 2000 - rank * 50,
    ratingInternational: 2050 - rank * 50,
    ratingNationalAtStart: 2000 - rank * 50,
    ratingInternationalAtStart: 2050 - rank * 50,
    fideId: `${4600000 + rank}`,
    federation: "GER",
    club: "SV Göppingen",
    active: true,
    withdrawnAt: null,
    withdrawnReason: null,
    group: null,
    subgroupId: null,
    userId: `U${rank}`,
    claimCode: `CLAIM${rank}`,
    createdAt: T0,
    ...over,
  };
}

function team(rank: number, memberRanks: number[], over: Row = {}): Row {
  return {
    id: `TM${rank}`,
    startingRank: rank,
    name: `Team ${rank}`,
    shortName: `T${rank}`,
    active: true,
    members: memberRanks.map((r, i) => ({ id: `M${rank}-${i}`, boardNumber: i + 1, playerId: `P${r}`, teamId: `TM${rank}` })),
    ...over,
  };
}

function pairing(board: number, white: number, black: number | null, result: string, over: Row = {}): Row {
  return {
    id: `pg-${board}-${white}-${black}-${String(over.koMatchNumber ?? "")}`,
    boardNumber: board,
    result,
    isManual: false,
    koBracketSlot: null,
    koMatchNumber: null,
    chess960Sp: null,
    whitePlayerId: `P${white}`,
    blackPlayerId: black === null ? null : `P${black}`,
    ...over,
  };
}

function round(n: number, over: Row = {}): Row {
  return {
    id: `R${n}`,
    roundNumber: n,
    status: "COMPLETED",
    wamPhase: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    chess960Sp: null,
    pairingSystem: null,
    stageId: "S0",
    pairings: [],
    teamPairings: [],
    excludedRounds: [],
    ...over,
  };
}

function stage(index: number, system: string, entrants: { players?: number[]; teams?: number[] }, over: Row = {}): Row {
  const id = `S${index}`;
  return {
    id,
    index,
    name: `Stage ${index}`,
    pairingSystem: system,
    status: "ACTIVE",
    rounds: 0,
    config: {},
    transitionRule: null,
    isPlayoff: false,
    parentStageId: null,
    groups: [],
    slots: [
      ...(entrants.players ?? []).map((r, i) => ({ seed: i + 1, entryRank: i + 1, groupId: null, playerId: `P${r}`, teamId: null })),
      ...(entrants.teams ?? []).map((r, i) => ({ seed: i + 1, entryRank: i + 1, groupId: null, playerId: null, teamId: `TM${r}` })),
    ],
    ...over,
  };
}

function teamPairing(id: string, matchNumber: number, home: number, away: number | null, boards: Row[], over: Row = {}): Row {
  return {
    id,
    homeScore: 0,
    awayScore: 0,
    isForfeit: false,
    isManual: false,
    matchNumber,
    koBracketSlot: null,
    koMatchNumber: null,
    homeTeamId: `TM${home}`,
    awayTeamId: away === null ? null : `TM${away}`,
    boardPairings: boards,
    ...over,
  };
}

function boardRow(n: number, white: number, black: number | null, result: string, whiteIsHome: boolean | null): Row {
  return {
    id: `bp-${n}-${white}`,
    boardNumber: n,
    result,
    chess960Sp: null,
    whiteIsHome,
    whitePlayerId: `P${white}`,
    blackPlayerId: black === null ? null : `P${black}`,
  };
}

// ─── The seven tournaments ───────────────────────────────────────────────────

const FIXTURES: Record<TournamentTypeValue, () => Row> = {
  // Five players (odd: a bye each round), a late entrant, a withdrawal, a
  // requested half-point bye, a forfeit, subgroups and every config table.
  SWISS: () =>
    tournamentRow("SWISS", {
      subgroups: [{ id: "SG1", name: "U18", createdAt: T0 }, { id: "SG2", name: "Senioren 60+", createdAt: T0 }],
      players: [
        player(1, { name: "Ödön Müller-Lüdenscheidt", subgroupId: "SG1" }),
        player(2, { name: "محمد العلي", subgroupId: "SG2" }),
        player(3, { name: "X".repeat(200) }),
        player(4, { active: false, withdrawnAt: "2026-03-01T15:00:00.000Z", withdrawnReason: "krank" }),
        player(5, { name: "Late Entry", createdAt: "2026-03-01T14:00:00.000Z", ratingNational: 0, ratingInternational: 0, ratingNationalAtStart: 0, ratingInternationalAtStart: 0 }),
      ],
      stages: [stage(0, "SWISS", { players: [1, 2, 3, 4, 5] })],
      roundsList: [
        round(1, {
          pairings: [pairing(1, 1, 3, "WHITE_WIN"), pairing(2, 4, 2, "BLACK_WIN_FORFEIT"), pairing(3, 5, null, "ZERO_POINT_BYE")],
        }),
        round(2, {
          status: "IN_PROGRESS",
          pairings: [pairing(1, 2, 1, "DRAW"), pairing(2, 3, 5, "NOT_PLAYED"), pairing(3, 4, null, "HALF_POINT_BYE")],
          excludedRounds: [{ id: "ex1", status: "APPROVED", requestedBy: "PLAYER", requestedAt: T0, note: "Hochzeit", playerId: "P4" }],
        }),
      ],
      tiebreakConfigs: [
        { id: "tb1", tiebreakType: "BUCHHOLZ_CUT1", priority: 1, parameters: { cut: 1 } },
        { id: "tb2", tiebreakType: "SONNEBORN_BERGER", priority: 2, parameters: null },
      ],
      categoryConfigs: [{ id: "c1", type: "AGE", name: "U18", maxValue: 18, minValue: null, priority: 1, genderFilter: null }],
      roundSchedules: [{ id: "rs1", roundNumber: 1, dateTime: "2026-03-01T10:00:00.000Z" }],
      reportLayouts: [{ id: "rl1", name: "Aushang", reportType: "STANDINGS", isDefault: true, columns: ["rank", "name"], fontSize: 12, fontFamily: "Arial", linesPerPage: 40 }],
      forbiddenPairs: [{ player1Id: "P1", player2Id: "P2" }],
      prizeConfigs: [{ id: "pz1", place: 1, amount: 100 }, { id: "pz2", place: 2, amount: 50.5 }],
      registrations: [{ id: "reg1", email: "p5@example.org", status: "APPROVED", playerData: { name: "Late Entry", _userId: "U5" }, rejectionNote: null, createdAt: T0, playerId: "P5" }],
      checkIns: [{ id: "ci1", method: "QR", checkedAt: T0, playerId: "P1" }],
    }),

  // Four players, Berger rounds, a round-robin host.
  ROUND_ROBIN: () =>
    tournamentRow("ROUND_ROBIN", {
      rounds: 3,
      rrHostPlayerId: "P2",
      players: [1, 2, 3, 4].map((r) => player(r)),
      stages: [stage(0, "ROUND_ROBIN", { players: [1, 2, 3, 4] }, { rounds: 3 })],
      roundsList: [
        round(1, { pairings: [pairing(1, 1, 4, "DRAW"), pairing(2, 2, 3, "WHITE_WIN")] }),
        round(2, { pairings: [pairing(1, 4, 3, "BLACK_WIN"), pairing(2, 1, 2, "DOUBLE_FORFEIT")] }),
        round(3, { status: "PAIRED", pairings: [pairing(1, 2, 4, "NOT_PLAYED"), pairing(2, 3, 1, "NOT_PLAYED")] }),
      ],
    }),

  // Two WAM groups (labels on the players), group-phase rounds.
  WAM: () =>
    tournamentRow("WAM", {
      wamKoEnabled: true,
      wamKoQualifyCount: 2,
      players: [
        player(1, { group: "1" }),
        player(2, { group: "1" }),
        player(3, { group: "2" }),
        player(4, { group: "2" }),
        player(5, { group: "2" }),
      ],
      stages: [stage(0, "WAM", { players: [1, 2, 3, 4, 5] })],
      roundsList: [
        round(1, { wamPhase: "GROUP", pairings: [pairing(1, 1, 2, "WHITE_WIN"), pairing(2, 3, 4, "DRAW"), pairing(3, 5, null, "BYE")] }),
        round(2, { wamPhase: "GROUP", status: "IN_PROGRESS", pairings: [pairing(1, 2, 1, "NOT_PLAYED"), pairing(2, 4, 5, "BLACK_WIN"), pairing(3, 3, null, "BYE")] }),
      ],
    }),

  // Six players (two byes in round 1), two-game matches, a manual resolution.
  KNOCKOUT: () =>
    tournamentRow("KNOCKOUT", {
      koBracketFormat: "SINGLE_ELIMINATION",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      koThirdPlaceMatch: true,
      koTotalRounds: 3,
      players: [1, 2, 3, 4, 5, 6].map((r) => player(r)),
      stages: [stage(0, "KNOCKOUT", { players: [1, 2, 3, 4, 5, 6] })],
      roundsList: [
        round(1, {
          koBracketType: "WINNER",
          koRoundIndex: 0,
          pairingSystem: "KNOCKOUT",
          koManualResolutions: [{ slotNumber: 3, winnerId: "P4" }],
          pairings: [
            pairing(1, 1, null, "BYE", { koBracketSlot: 1, koMatchNumber: 1 }),
            pairing(2, 2, null, "BYE", { koBracketSlot: 2, koMatchNumber: 1 }),
            pairing(3, 3, 6, "WHITE_WIN", { koBracketSlot: 3, koMatchNumber: 1 }),
            pairing(3, 6, 3, "WHITE_WIN", { koBracketSlot: 3, koMatchNumber: 2 }),
            pairing(4, 4, 5, "DRAW", { koBracketSlot: 4, koMatchNumber: 1 }),
            pairing(4, 5, 4, "BLACK_WIN", { koBracketSlot: 4, koMatchNumber: 2 }),
          ],
        }),
        round(2, {
          koBracketType: "WINNER",
          koRoundIndex: 0,
          koTiebreakStage: "ARMAGEDDON",
          koParentRoundNumber: 1,
          pairingSystem: "KNOCKOUT",
          pairings: [pairing(1, 3, 6, "BLACK_WIN", { koBracketSlot: 3, koMatchNumber: 1 })],
        }),
      ],
    }),

  // Three teams of two boards: a team bye each round, boards with the recorded side.
  SWISS_TEAM: () =>
    tournamentRow("SWISS_TEAM", {
      pairingsAccordingTo: "MATCH_POINTS_2_1_0",
      matchPointsForBye: 2,
      players: [1, 2, 3, 4, 5, 6, 7].map((r) => player(r)),
      teams: [team(1, [1, 2]), team(2, [3, 4, 7]), team(3, [5, 6], { active: false })],
      stages: [stage(0, "SWISS_TEAM", { teams: [1, 2, 3] })],
      roundsList: [
        round(1, {
          teamPairings: [
            teamPairing("tp1", 1, 1, 2, [boardRow(1, 1, 3, "WHITE_WIN", true), boardRow(2, 4, 2, "DRAW", false)], { homeScore: 1.5, awayScore: 0.5 }),
            teamPairing("tp2", 2, 3, null, [], { homeScore: 2, awayScore: 0, isForfeit: false }),
          ],
        }),
        round(2, {
          status: "IN_PROGRESS",
          teamPairings: [
            teamPairing("tp3", 1, 2, 3, [boardRow(1, 3, 5, "NOT_PLAYED", true), boardRow(2, 6, 7, "WHITE_WIN_FORFEIT", false)], { isManual: true }),
            teamPairing("tp4", 2, 1, null, []),
          ],
        }),
      ],
    }),

  // Four teams, one short of a board (a forfeit board without black).
  RR_TEAM: () =>
    tournamentRow("RR_TEAM", {
      rounds: 3,
      players: [1, 2, 3, 4, 5, 6, 7].map((r) => player(r)),
      teams: [team(1, [1, 2]), team(2, [3, 4]), team(3, [5, 6]), team(4, [7])],
      stages: [stage(0, "RR_TEAM", { teams: [1, 2, 3, 4] }, { rounds: 3 })],
      roundsList: [
        round(1, {
          teamPairings: [
            teamPairing("a", 1, 1, 4, [boardRow(1, 1, 7, "DRAW", true), boardRow(2, 2, null, "WHITE_WIN_FORFEIT", true)], { homeScore: 1.5, awayScore: 0.5 }),
            teamPairing("b", 2, 2, 3, [boardRow(1, 3, 5, "BLACK_WIN", true), boardRow(2, 6, 4, "BLACK_WIN", false)], { homeScore: 1, awayScore: 1 }),
          ],
        }),
      ],
    }),

  // Three teams in a bracket: a team bye, a manual resolution naming a team.
  KNOCKOUT_TEAM: () =>
    tournamentRow("KNOCKOUT_TEAM", {
      koBracketFormat: "SINGLE_ELIMINATION",
      koTotalRounds: 2,
      players: [1, 2, 3, 4, 5, 6].map((r) => player(r)),
      teams: [team(1, [1, 2]), team(2, [3, 4]), team(3, [5, 6])],
      stages: [stage(0, "KNOCKOUT_TEAM", { teams: [1, 2, 3] })],
      roundsList: [
        round(1, {
          koBracketType: "WINNER",
          koRoundIndex: 0,
          pairingSystem: "KNOCKOUT_TEAM",
          koManualResolutions: [{ slotNumber: 2, winnerId: "TM2" }],
          teamPairings: [
            teamPairing("k1", 1, 1, null, [], { koBracketSlot: 1, koMatchNumber: 1 }),
            teamPairing("k2", 2, 2, 3, [boardRow(1, 3, 5, "DRAW", true), boardRow(2, 6, 4, "DRAW", false)], { koBracketSlot: 2, koMatchNumber: 1, homeScore: 1, awayScore: 1 }),
          ],
        }),
      ],
    }),
};

// ─── Rebuild a plan into the database shape ──────────────────────────────────

const undb = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === Prisma.DbNull ? null : v]));

const byKey = <T extends Row>(rows: T[], key: string) => [...rows].sort((a, b) => (a[key] as number) - (b[key] as number));

function rebuild(plan: BackupRowPlan, backup: Row): Row {
  const t = backup.tournament as Row;
  const roundsList = plan.round.map((r) => ({
    ...undb(r),
    pairings: byKey(plan.pairing.filter((p) => p.roundId === r.id).map(undb), "boardNumber"),
    teamPairings: byKey(plan.teamPairing.filter((tp) => tp.roundId === r.id).map(undb), "matchNumber").map((tp) => ({
      ...tp,
      boardPairings: byKey(plan.boardPairing.filter((bp) => bp.teamPairingId === tp.id).map(undb), "boardNumber"),
    })),
    excludedRounds: plan.excludedRound.filter((e) => e.roundId === r.id).map(undb),
  }));
  return {
    ...buildTournamentData(t),
    id: "NEW",
    isTestCopy: t.isTestCopy,
    koTotalRounds: t.koTotalRounds ?? null,
    rrHostPlayerId: plan.tournament.rrHostPlayerId,
    subgroups: plan.subgroup.map(undb),
    players: byKey(plan.player.map(undb), "startingRank"),
    teams: byKey(plan.team.map(undb), "startingRank").map((tm) => ({
      ...tm,
      members: byKey(plan.teamMember.filter((m) => m.teamId === tm.id).map(undb), "boardNumber"),
    })),
    stages: byKey(plan.stage.map(undb), "index").map((s) => ({
      ...s,
      groups: byKey(plan.stageGroup.filter((g) => g.stageId === s.id).map(undb), "index"),
      slots: byKey(plan.stageSlot.filter((sl) => sl.stageId === s.id).map(undb), "seed"),
    })),
    roundsList,
    tiebreakConfigs: byKey(plan.tiebreakConfig.map(undb), "priority"),
    categoryConfigs: byKey(plan.categoryConfig.map(undb), "priority"),
    roundSchedules: byKey(plan.roundSchedule.map(undb), "roundNumber"),
    reportLayouts: plan.reportLayout.map(undb),
    forbiddenPairs: plan.forbiddenPair.map(undb),
    prizeConfigs: byKey(plan.prizeConfig.map(undb), "place"),
    registrations: plan.registration.map(undb),
    teamRegistrations: plan.teamRegistration.map(undb),
    checkIns: plan.checkIn.map(undb),
  };
}

async function exportOf(row: Row): Promise<Row> {
  vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(row as never);
  return JSON.parse(JSON.stringify(await buildBackupJson(String(row.id))));
}

function comparable(backup: Row): Row {
  const { exportedAt: _e, ...rest } = backup;
  const { id: _id, ...tournament } = rest.tournament as Row;
  // A team's `sourceId` is its row id when backed up (team leagues, Phase 5
  // review m21: what a same-tournament restore re-links its officials by): a
  // restored team has a new id, as every restored row.
  const teams = Array.isArray(rest.teams) ? (rest.teams as Row[]).map(({ sourceId: _s, ...t }) => t) : rest.teams;
  return { ...rest, tournament, teams };
}

const ALL_USERS = new Set(["U1", "U2", "U3", "U4", "U5", "U6", "U7"]);

async function roundTrip(type: TournamentTypeValue, sameTournament = true) {
  const first = await exportOf(FIXTURES[type]());
  let n = 0;
  const plan = planBackupRows("NEW", first, { sameTournament, existingUserIds: sameTournament ? ALL_USERS : new Set() }, () => `n${String(++n).padStart(4, "0")}`);
  const second = await exportOf(rebuild(plan, first));
  return { first, plan, second };
}

/** Every game as `round:board:white-black:result`, by rank. */
function games(backup: Row): string[] {
  const out: string[] = [];
  for (const r of backup.rounds as Row[]) {
    for (const p of r.pairings as Row[]) out.push(`${r.roundNumber}:${p.boardNumber}:${p.whitePlayerRank}-${p.blackPlayerRank}:${p.result}:${p.koMatchNumber ?? ""}`);
    for (const tp of (r.teamPairings as Row[]) ?? []) {
      for (const bp of tp.boardPairings as Row[]) out.push(`${r.roundNumber}:T${tp.homeTeamRank}-${tp.awayTeamRank}:${bp.boardNumber}:${bp.whitePlayerRank}-${bp.blackPlayerRank}:${bp.result}`);
    }
  }
  return out.sort();
}

beforeEach(() => vi.mocked(db.tournament.findUnique).mockReset());

describe.each(TOURNAMENT_TYPES.map((t) => [t]))("%s: backup → restore → backup", (type) => {
  it("the export passes the restore's validation", async () => {
    const backup = await exportOf(FIXTURES[type]());
    const parsed = backupSchema.safeParse(backup);
    expect(parsed.success, JSON.stringify(parsed.error?.issues?.slice(0, 3))).toBe(true);
  });

  it("a second export of the restored tournament equals the first (nothing lost, nothing invented)", async () => {
    const { first, second } = await roundTrip(type);
    expect(comparable(second)).toEqual(comparable(first));
  });

  it("every game and result comes back on the same board between the same players", async () => {
    const { first, second } = await roundTrip(type);
    expect(games(second)).toEqual(games(first));
    expect(games(first).length).toBeGreaterThan(0);
  });

  it("every restored game, board, slot and roster points at a restored player / team (no dangling id)", async () => {
    const { plan } = await roundTrip(type);
    const players = new Set(plan.player.map((p) => p.id));
    const teams = new Set(plan.team.map((t) => t.id));
    for (const p of [...plan.pairing, ...plan.boardPairing]) {
      expect(players.has(p.whitePlayerId as string)).toBe(true);
      if (p.blackPlayerId !== null) expect(players.has(p.blackPlayerId as string)).toBe(true);
    }
    for (const m of plan.teamMember) expect(players.has(m.playerId as string)).toBe(true);
    for (const tp of plan.teamPairing) {
      expect(teams.has(tp.homeTeamId as string)).toBe(true);
      if (tp.awayTeamId !== null) expect(teams.has(tp.awayTeamId as string)).toBe(true);
    }
    for (const s of plan.stageSlot) expect(players.has(s.playerId as string) || teams.has(s.teamId as string)).toBe(true);
    const stages = new Set(plan.stage.map((s) => s.id));
    for (const r of plan.round) expect(stages.has(r.stageId as string)).toBe(true);
  });

  it("restored as another tournament's backup: no profile link or claim code travels, everything else does", async () => {
    const { first, plan } = await roundTrip(type, false);
    for (const p of plan.player) {
      expect(p).not.toHaveProperty("userId");
      expect(p).not.toHaveProperty("claimCode");
      expect(p.email).toMatch(/@example\.org$/);
    }
    const sameRanks = (first.players as Row[]).map((p) => p.startingRank);
    expect(plan.player.map((p) => p.startingRank)).toEqual(sameRanks);
  });

  it("a restore of the restore is stable (backup of backup of backup unchanged)", async () => {
    const { second } = await roundTrip(type);
    let n = 0;
    const plan = planBackupRows("NEW2", second, { sameTournament: true, existingUserIds: ALL_USERS }, () => `m${String(++n).padStart(4, "0")}`);
    const third = await exportOf({ ...rebuild(plan, second), id: "NEW2" });
    expect(comparable(third)).toEqual(comparable(second));
  });
});

describe("what an arbiter checks after a restore", () => {
  it("SWISS: the withdrawn player stays withdrawn with date and reason; the late entrant keeps its entry time", async () => {
    const { plan } = await roundTrip("SWISS");
    const p4 = plan.player.find((p) => p.startingRank === 4)!;
    expect(p4).toMatchObject({ active: false, withdrawnAt: "2026-03-01T15:00:00.000Z", withdrawnReason: "krank" });
    expect(plan.player.find((p) => p.startingRank === 5)!.createdAt).toBe("2026-03-01T14:00:00.000Z");
  });

  it("SWISS: the requested half-point bye of round 2 is restored for the same player and round", async () => {
    const { plan } = await roundTrip("SWISS");
    const r2 = plan.round.find((r) => r.roundNumber === 2)!;
    const p4 = plan.player.find((p) => p.startingRank === 4)!;
    expect(plan.excludedRound).toEqual([
      expect.objectContaining({ roundId: r2.id, playerId: p4.id, status: "APPROVED", requestedBy: "PLAYER", note: "Hochzeit" }),
    ]);
  });

  it("SWISS: umlaut, Arabic and 200-character names come back byte for byte", async () => {
    const { plan } = await roundTrip("SWISS");
    expect(plan.player.map((p) => p.name).slice(0, 3)).toEqual(["Ödön Müller-Lüdenscheidt", "محمد العلي", "X".repeat(200)]);
  });

  it("SWISS: subgroups by name, the forbidden pair and the tiebreak order come back", async () => {
    const { plan } = await roundTrip("SWISS");
    const sg = new Map(plan.subgroup.map((s) => [s.id, s.name]));
    expect(plan.player.slice(0, 2).map((p) => sg.get(p.subgroupId as string))).toEqual(["U18", "Senioren 60+"]);
    expect(plan.tiebreakConfig.map((c) => [c.tiebreakType, c.priority])).toEqual([["BUCHHOLZ_CUT1", 1], ["SONNEBORN_BERGER", 2]]);
    expect(plan.tiebreakConfig[1].parameters).toBe(Prisma.DbNull);
    const [fp] = plan.forbiddenPair;
    const rankOf = (id: unknown) => plan.player.find((p) => p.id === id)!.startingRank;
    expect([rankOf(fp.player1Id), rankOf(fp.player2Id)]).toEqual([1, 2]);
  });

  it("SWISS: a registration of another tournament's backup loses its account link but keeps the data", async () => {
    const { plan } = await roundTrip("SWISS", false);
    expect(plan.registration[0].playerData).toEqual({ name: "Late Entry" });
    const own = await roundTrip("SWISS", true);
    expect(own.plan.registration[0].playerData).toEqual({ name: "Late Entry", _userId: "U5" });
  });

  it("SWISS: the arbiter's settings come back (JaVaFo, rapid 15+5, Baku acceleration, chief arbiter)", async () => {
    const { second } = await roundTrip("SWISS");
    expect(second.tournament).toMatchObject({
      pairingEngine: "JAVAFO",
      timeControlType: "RAPID",
      timeControl: "15+5",
      accelerationType: "BAKU",
      chiefArbiter: "Jürgen Weiß",
      location: "Göppingen",
    });
  });

  it("ROUND_ROBIN: the host player is the same player (by rank) after the restore", async () => {
    const { first, plan } = await roundTrip("ROUND_ROBIN");
    expect((first.tournament as Row).rrHostPlayerRank).toBe(2);
    expect(plan.player.find((p) => p.id === plan.tournament.rrHostPlayerId)!.startingRank).toBe(2);
  });

  it("ROUND_ROBIN: a double forfeit and a paired, not yet played round come back as they were", async () => {
    const { second } = await roundTrip("ROUND_ROBIN");
    const rounds = second.rounds as Row[];
    expect((rounds[1].pairings as Row[]).map((p) => p.result)).toEqual(["BLACK_WIN", "DOUBLE_FORFEIT"]);
    expect(rounds[2].status).toBe("PAIRED");
  });

  it("WAM: group labels and the GROUP phase of every round survive", async () => {
    const { plan } = await roundTrip("WAM");
    expect(plan.player.map((p) => p.group)).toEqual(["1", "1", "2", "2", "2"]);
    expect(plan.round.map((r) => r.wamPhase)).toEqual(["GROUP", "GROUP"]);
  });

  it("KNOCKOUT: the manual resolution names the same player after the restore", async () => {
    const { plan } = await roundTrip("KNOCKOUT");
    const r1 = plan.round.find((r) => r.roundNumber === 1)!;
    const p4 = plan.player.find((p) => p.startingRank === 4)!;
    expect(r1.koManualResolutions).toEqual([{ slotNumber: 3, winnerId: p4.id }]);
    expect(plan.round.find((r) => r.roundNumber === 2)!.koManualResolutions).toBe(Prisma.DbNull);
  });

  it("KNOCKOUT: both games of a two-game match keep their slot and game number; the armageddon round its parent", async () => {
    const { plan } = await roundTrip("KNOCKOUT");
    const slot3 = plan.pairing.filter((p) => p.koBracketSlot === 3).map((p) => p.koMatchNumber);
    expect(slot3.sort()).toEqual([1, 1, 2]);
    expect(plan.round.find((r) => r.roundNumber === 2)).toMatchObject({ koTiebreakStage: "ARMAGEDDON", koParentRoundNumber: 1, koRoundIndex: 0 });
  });

  it("KNOCKOUT_TEAM: the manual resolution names the same team; the bracket bye stays a team bye", async () => {
    const { plan } = await roundTrip("KNOCKOUT_TEAM");
    const t2 = plan.team.find((t) => t.startingRank === 2)!;
    expect(plan.round[0].koManualResolutions).toEqual([{ slotNumber: 2, winnerId: t2.id }]);
    expect(plan.teamPairing.find((tp) => tp.koBracketSlot === 1)!.awayTeamId).toBeNull();
  });

  it("SWISS_TEAM: the withdrawn team stays withdrawn, hand-placed matches stay manual, match numbers stay", async () => {
    const { plan } = await roundTrip("SWISS_TEAM");
    expect(plan.team.map((t) => t.active)).toEqual([true, true, false]);
    expect(plan.teamPairing.map((tp) => [tp.matchNumber, tp.isManual])).toEqual([[1, false], [2, false], [1, true], [2, false]]);
  });

  it("SWISS_TEAM: the recorded side of every board (whiteIsHome) survives", async () => {
    const { plan } = await roundTrip("SWISS_TEAM");
    expect(plan.boardPairing.map((b) => b.whiteIsHome)).toEqual([true, false, true, false]);
  });

  it("RR_TEAM: a board the short team could not staff stays a forfeit without black", async () => {
    const { plan } = await roundTrip("RR_TEAM");
    const short = plan.boardPairing.find((b) => b.blackPlayerId === null)!;
    expect(short.result).toBe("WHITE_WIN_FORFEIT");
    expect(plan.teamMember.filter((m) => m.teamId === plan.team[3].id)).toHaveLength(1);
  });

  it("RR_TEAM: stored match scores (1.5–0.5, 1–1) come back unchanged", async () => {
    const { plan } = await roundTrip("RR_TEAM");
    expect(plan.teamPairing.map((tp) => [tp.homeScore, tp.awayScore])).toEqual([[1.5, 0.5], [1, 1]]);
  });
});

describe("a multi-stage pipeline survives (Swiss qualifier → knockout final)", () => {
  function pipeline(): Row {
    const base = FIXTURES.SWISS();
    return {
      ...base,
      stages: [
        stage(0, "SWISS", { players: [1, 2, 3, 4, 5] }, { status: "COMPLETED", rounds: 2, transitionRule: { kind: "TOP_K", k: 2, seeding: "BY_RANK", tieAtCut: "PLAYOFF" } }),
        stage(1, "KNOCKOUT", { players: [1, 2] }, { status: "ACTIVE", parentStageId: null }),
        stage(2, "ROUND_ROBIN", { players: [2, 3] }, { status: "PENDING", isPlayoff: true, parentStageId: "S0" }),
      ],
      roundsList: [...(base.roundsList as Row[]), round(3, { stageId: "S1", koBracketType: "WINNER", koRoundIndex: 0, pairingSystem: "KNOCKOUT", status: "PAIRED", pairings: [pairing(1, 1, 2, "NOT_PLAYED", { koBracketSlot: 1, koMatchNumber: 1 })] })],
    };
  }

  it("stages, their order, rule, playoff parent and each round's stage are unchanged", async () => {
    const first = await exportOf(pipeline());
    let n = 0;
    const plan = planBackupRows("NEW", first, { sameTournament: true, existingUserIds: ALL_USERS }, () => `q${++n}`);
    const second = await exportOf(rebuild(plan, first));
    expect(comparable(second)).toEqual(comparable(first));
    expect((second.stages as Row[]).map((s) => [s.index, s.pairingSystem, s.status, s.parentStageIndex])).toEqual([
      [0, "SWISS", "COMPLETED", null],
      [1, "KNOCKOUT", "ACTIVE", null],
      [2, "ROUND_ROBIN", "PENDING", 0],
    ]);
    expect((second.rounds as Row[]).map((r) => r.stageIndex)).toEqual([0, 0, 1]);
  });
});

// Decision D7-1: two players of one starting rank (data from before starting
// ranks were kept unique) keep their own games through backup → restore.
describe("two players of one starting rank survive backup → restore → backup", () => {
  function duplicateRank(): Row {
    return tournamentRow("SWISS", {
      players: [player(1, { name: "Anna" }), player(1, { id: "P1b", name: "Ben", claimCode: "CLAIM1b", userId: "U5" }), player(2, { name: "Cara" }), player(3, { name: "Dora" })],
      stages: [stage(0, "SWISS", { players: [1, 2, 3] })],
      roundsList: [
        round(1, {
          pairings: [
            pairing(1, 1, 2, "WHITE_WIN"),
            pairing(2, 3, null, "BLACK_WIN", { whitePlayerId: "P1b", blackPlayerId: "P3" }),
          ],
        }),
      ],
    });
  }

  /** Every game as `white-black:result`, by player name. */
  function namedGames(backup: Row): string[] {
    const name = new Map((backup.players as Row[]).map((p) => [p.refRank ?? p.startingRank, p.name]));
    return (backup.rounds as Row[]).flatMap((r) =>
      (r.pairings as Row[]).map((p) => `${name.get(p.whitePlayerRank as number)}-${name.get(p.blackPlayerRank as number)}:${p.result}`),
    );
  }

  it("the file writes a refRank per player, passes validation, and every game keeps its players", async () => {
    const first = await exportOf(duplicateRank());
    expect((first.players as Row[]).map((p) => [p.name, p.startingRank, p.refRank])).toEqual([
      ["Anna", 1, 1],
      ["Ben", 1, 2],
      ["Cara", 2, 3],
      ["Dora", 3, 4],
    ]);
    expect(backupSchema.safeParse(first).success).toBe(true);
    expect(namedGames(first)).toEqual(["Anna-Cara:WHITE_WIN", "Ben-Dora:BLACK_WIN"]);

    let n = 0;
    const plan = planBackupRows("NEW", first, { sameTournament: true, existingUserIds: ALL_USERS }, () => `d${++n}`);
    // Both players come back with their own (duplicate) starting rank; no refRank column is written.
    expect(plan.player.map((p) => [p.name, p.startingRank])).toEqual([["Anna", 1], ["Ben", 1], ["Cara", 2], ["Dora", 3]]);
    for (const p of plan.player) expect(p).not.toHaveProperty("refRank");
    const second = await exportOf(rebuild(plan, first));
    expect(namedGames(second)).toEqual(namedGames(first));
    expect(comparable(second)).toEqual(comparable(first));
  });

  it("the same tournament once its ranks are unique again writes no refRank (the file of an ordinary tournament is unchanged)", async () => {
    const first = await exportOf(FIXTURES.SWISS());
    for (const p of first.players as Row[]) expect(p).not.toHaveProperty("refRank");
  });
});
