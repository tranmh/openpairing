/**
 * The backup carries every column of every tournament model, or says why not
 * (altbach-day FINDING-25 / FINDING-33).
 *
 * 1. Drift against Prisma: every scalar column of every carried model has a
 *    policy in src/lib/backup-fields.ts (compared with Prisma's
 *    `<Model>ScalarFieldEnum`), and every model with a relation chain to
 *    Tournament (prisma/schema.prisma) is listed in `BACKUP_MODELS`. A new
 *    column or model fails here until it is decided.
 * 2. Round trip: a tournament whose every carried column holds a distinct
 *    value, exported with `buildBackupJson` and planned back with
 *    `planBackupRows`, writes each of those values into the same column of
 *    the same row, and every reference to the restored row it named.
 */
import { describe, expect, test, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { Prisma } from "@/generated/prisma/client";

vi.mock("@/lib/db", () => ({ db: { tournament: { findUnique: vi.fn() } } }));

import { db } from "@/lib/db";
import {
  BACKUP_MODELS,
  PLAYER_BACKUP_FIELDS,
  TOURNAMENT_BACKUP_FIELDS,
  type BackupFieldTable,
} from "../backup-fields";
import { TOURNAMENT_CLONEABLE_FIELDS, TOURNAMENT_NON_CLONEABLE_FIELDS } from "../tournament-cloneable-fields";
import { buildBackupJson } from "../backup";
import { planBackupRows, type BackupRowPlan } from "../backup-write";
import { backupSchema } from "../validations/backup";

const ROOT = join(__dirname, "..", "..", "..");

const carriedTables = Object.entries(BACKUP_MODELS).filter(
  (e): e is [string, BackupFieldTable] => !("notCarried" in e[1]),
);

function scalarFields(model: string): string[] {
  const e = (Prisma as unknown as Record<string, Record<string, string> | undefined>)[`${model}ScalarFieldEnum`];
  if (!e) throw new Error(`Prisma has no ${model}ScalarFieldEnum`);
  return Object.keys(e).sort();
}

/** Models with a relation chain to Tournament, from the schema's `@relation(fields: …)` lines. */
function tournamentModels(): string[] {
  const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf-8");
  const refs = new Map<string, Set<string>>();
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const targets = new Set<string>();
    for (const line of m[2].split("\n")) {
      const r = line.match(/^\s+\w+\s+(\w+)\??\s+@relation\([^)]*fields:/);
      if (r) targets.add(r[1]);
    }
    refs.set(m[1], targets);
  }
  const found = new Set(["Tournament"]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const [model, targets] of refs) {
      if (found.has(model)) continue;
      if ([...targets].some((t) => found.has(t))) {
        found.add(model);
        changed = true;
      }
    }
  }
  return [...found].sort();
}

describe("backup field tables vs Prisma", () => {
  test.each(carriedTables.filter(([m]) => m !== "Tournament"))(
    "%s: every column is decided (carry / ref / sameTournament / parent / fresh / skip)",
    (model, table) => {
      expect(
        Object.keys(table).sort(),
        `${model}: classify every column in src/lib/backup-fields.ts (a new column must be carried or skipped with a reason)`,
      ).toEqual(scalarFields(model));
    },
  );

  test("Tournament: every column is a carried setting or decided in TOURNAMENT_BACKUP_FIELDS", () => {
    const decided = [...TOURNAMENT_CLONEABLE_FIELDS, ...Object.keys(TOURNAMENT_BACKUP_FIELDS)].sort();
    expect(decided, "classify the new Tournament column in tournament-cloneable-fields.ts / backup-fields.ts").toEqual(
      scalarFields("Tournament"),
    );
    // The settings travel through buildTournamentData; the table decides exactly the rest.
    expect(Object.keys(TOURNAMENT_BACKUP_FIELDS).sort()).toEqual(Object.keys(TOURNAMENT_NON_CLONEABLE_FIELDS).sort());
  });

  test("every model below a tournament is carried or not carried with a reason", () => {
    expect(
      Object.keys(BACKUP_MODELS).sort(),
      "a new model hangs off a tournament: add it to BACKUP_MODELS (src/lib/backup-fields.ts)",
    ).toEqual(tournamentModels());
    for (const [model, entry] of Object.entries(BACKUP_MODELS)) {
      if ("notCarried" in entry) expect(String(entry.notCarried).length, model).toBeGreaterThan(10);
    }
  });

  test("the reported losses are carried: e-mail, grade, withdrawal, wamPhase, registrations, missed rounds", () => {
    for (const f of ["email", "klassenstufe", "pkz", "dwzIndex", "withdrawnAt", "withdrawnReason", "entryFeeStatus", "profileConsent"]) {
      expect(PLAYER_BACKUP_FIELDS[f].kind, f).toBe("carry");
    }
    expect(PLAYER_BACKUP_FIELDS.userId.kind).toBe("sameTournament");
    expect((BACKUP_MODELS.Round as BackupFieldTable).wamPhase.kind).toBe("carry");
    expect((BACKUP_MODELS.Round as BackupFieldTable).pairingSystem.kind).toBe("carry");
    expect((BACKUP_MODELS.TeamPairing as BackupFieldTable).matchNumber.kind).toBe("carry");
    for (const m of ["Registration", "TeamRegistration", "CheckIn", "ExcludedRound", "Subgroup", "Stage"]) {
      expect("notCarried" in BACKUP_MODELS[m], m).toBe(false);
    }
  });
});

// ─── Round trip ────────────────────────────────────────────────────────────

const VALUE_KINDS = new Set(["carry", "carryJson", "sameTournament"]);

/** A row whose every carried column holds `<Model>.<column>#<n>`, plus `extra`. */
function row(model: string, n: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const table = BACKUP_MODELS[model] as BackupFieldTable;
  const out: Record<string, unknown> = {};
  for (const [field, policy] of Object.entries(table)) {
    if (VALUE_KINDS.has(policy.kind)) out[field] = `${model}.${field}#${n}`;
  }
  return { ...out, ...extra };
}

function sourceTournament() {
  const players = [1, 2, 3].map((rank) =>
    row("Player", rank, { id: `P${rank}`, startingRank: rank, subgroupId: rank === 1 ? "SG1" : null, userId: `U${rank}`, tournamentId: "T" }),
  );
  const teams = [1, 2].map((rank) =>
    row("Team", rank, {
      id: `TM${rank}`,
      startingRank: rank,
      members: [row("TeamMember", rank, { playerId: `P${rank}`, teamId: `TM${rank}` })],
    }),
  );
  return {
    ...row("Tournament", 1),
    id: "T",
    name: "Source",
    type: "SWISS",
    status: "IN_PROGRESS",
    rrHostPlayerId: "P2",
    subgroups: [row("Subgroup", 1, { id: "SG1", name: "Juniors" })],
    players,
    teams,
    stages: [
      {
        ...row("Stage", 0, { id: "S0", index: 0, parentStageId: null }),
        groups: [row("StageGroup", 0, { id: "G0", index: 0, stageId: "S0" })],
        slots: [row("StageSlot", 0, { groupId: "G0", playerId: "P3", teamId: null })],
      },
      {
        ...row("Stage", 1, { id: "S1", index: 1, parentStageId: "S0" }),
        groups: [],
        slots: [row("StageSlot", 1, { groupId: null, playerId: null, teamId: "TM2" })],
      },
    ],
    roundsList: [
      {
        ...row("Round", 1, { id: "R1", stageId: "S1", koManualResolutions: [{ slotNumber: 1, winnerId: "P1" }, { slotNumber: 2, winnerId: "TM2" }] }),
        pairings: [
          row("Pairing", 1, {
            whitePlayerId: "P1",
            blackPlayerId: "P2",
            // Online play: the game played on this pairing (docs/plans/online-play.md, "Saved games").
            onlineGame: row("OnlineGame", 1, { id: "OG1", tournamentId: "T", roundId: "R1", pairingId: "PA1", boardPairingId: null }),
          }),
        ],
        teamPairings: [
          {
            ...row("TeamPairing", 1, { homeTeamId: "TM1", awayTeamId: "TM2" }),
            boardPairings: [
              row("BoardPairing", 1, {
                whitePlayerId: "P1",
                blackPlayerId: "P2",
                onlineGame: row("OnlineGame", 2, { id: "OG2", tournamentId: "T", roundId: "R1", pairingId: null, boardPairingId: "BP1" }),
              }),
            ],
          },
        ],
        excludedRounds: [row("ExcludedRound", 1, { playerId: "P3" })],
      },
    ],
    tiebreakConfigs: [row("TiebreakConfig", 1)],
    categoryConfigs: [row("CategoryConfig", 1)],
    roundSchedules: [row("RoundSchedule", 1)],
    reportLayouts: [row("ReportLayout", 1)],
    forbiddenPairs: [{ player1Id: "P1", player2Id: "P3" }],
    prizeConfigs: [row("PrizeConfig", 1)],
    registrations: [row("Registration", 1, { playerId: "P1", registeredByUserId: "U3", playerData: { name: "A", _userId: "U1" } })],
    teamRegistrations: [row("TeamRegistration", 1, { teamId: "TM1", teamData: { name: "Team", _userId: "U9" } })],
    checkIns: [row("CheckIn", 1, { playerId: "P2" })],
  };
}

const PLAN_MODEL: Record<string, keyof BackupRowPlan> = {
  Player: "player",
  Subgroup: "subgroup",
  Team: "team",
  TeamMember: "teamMember",
  Stage: "stage",
  StageGroup: "stageGroup",
  StageSlot: "stageSlot",
  Round: "round",
  Pairing: "pairing",
  TeamPairing: "teamPairing",
  BoardPairing: "boardPairing",
  OnlineGame: "onlineGame",
  ExcludedRound: "excludedRound",
  Registration: "registration",
  TeamRegistration: "teamRegistration",
  CheckIn: "checkIn",
  TiebreakConfig: "tiebreakConfig",
  CategoryConfig: "categoryConfig",
  RoundSchedule: "roundSchedule",
  ReportLayout: "reportLayout",
  ForbiddenPair: "forbiddenPair",
  PrizeConfig: "prizeConfig",
};

async function roundTrip(ctx: { sameTournament: boolean; existingUserIds: Set<string> }) {
  vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(sourceTournament() as never);
  const backup = JSON.parse(JSON.stringify(await buildBackupJson("T")));
  let n = 0;
  const plan = planBackupRows("NEW", backup, ctx, () => `id${++n}`);
  return { backup, plan };
}

describe("backup round trip: every carried column comes back", () => {
  test("every carry column of every model is written into the restored row", async () => {
    const { plan } = await roundTrip({ sameTournament: true, existingUserIds: new Set(["U1", "U2", "U3"]) });
    for (const [model, key] of Object.entries(PLAN_MODEL)) {
      const table = BACKUP_MODELS[model] as BackupFieldTable;
      const written = plan[key] as Array<Record<string, unknown>>;
      expect(written.length, `${model}: rows written`).toBeGreaterThan(0);
      const first = written[0];
      for (const [field, policy] of Object.entries(table)) {
        if (!VALUE_KINDS.has(policy.kind)) continue;
        // Key columns hold their real values (rank, index, name, the envelopes).
        // userId holds a real user id (the user-link rule is tested below).
        if (["startingRank", "index", "name", "playerData", "teamData", "subgroupName", "userId", "registeredByUserId"].includes(field)) continue;
        // Team.squadSnapshot is trimmed on export (Phase 4 review M2:
        // `backupSquadSnapshot`, no contact data): a marker string is no
        // snapshot and leaves as null; a real one is pinned in
        // lineup-review-pure.test.ts and lineup-review-fixes.pglite.test.ts.
        if (model === "Team" && field === "squadSnapshot") {
          expect(first[field], `${model}.${field}`).toBe(Prisma.DbNull);
          continue;
        }
        expect(first[field], `${model}.${field}`).toEqual(expect.stringMatching(new RegExp(`^${model}\\.${field}#`)));
      }
    }
  });

  test("every reference points at the restored row it named", async () => {
    const { plan } = await roundTrip({ sameTournament: true, existingUserIds: new Set(["U1", "U2", "U3"]) });
    const playerId = (rank: number) => plan.player.find((p) => p.startingRank === rank)!.id;
    const teamId = (rank: number) => plan.team.find((t) => t.startingRank === rank)!.id;
    const stageId = (index: number) => plan.stage.find((s) => s.index === index)!.id;

    expect(plan.tournament.rrHostPlayerId).toBe(playerId(2));
    expect(plan.player.map((p) => p.tournamentId)).toEqual(["NEW", "NEW", "NEW"]);
    expect(plan.player[0].subgroupId).toBe(plan.subgroup[0].id);
    expect(plan.player[1]).not.toHaveProperty("subgroupId");
    expect(plan.teamMember.map((m) => [m.playerId, m.teamId])).toEqual([
      [playerId(1), teamId(1)],
      [playerId(2), teamId(2)],
    ]);
    expect(plan.stage[1].parentStageId).toBe(stageId(0));
    expect(plan.stageGroup[0].stageId).toBe(stageId(0));
    expect(plan.stageSlot.map((s) => [s.stageId, s.groupId, s.playerId, s.teamId])).toEqual([
      [stageId(0), plan.stageGroup[0].id, playerId(3), null],
      [stageId(1), null, null, teamId(2)],
    ]);
    const round = plan.round[0];
    expect(round.stageId).toBe(stageId(1));
    expect(round.koManualResolutions).toEqual([
      { slotNumber: 1, winnerId: playerId(1) },
      { slotNumber: 2, winnerId: teamId(2) },
    ]);
    expect(plan.pairing[0]).toMatchObject({ roundId: round.id, whitePlayerId: playerId(1), blackPlayerId: playerId(2) });
    expect(plan.teamPairing[0]).toMatchObject({ roundId: round.id, homeTeamId: teamId(1), awayTeamId: teamId(2) });
    expect(plan.boardPairing[0]).toMatchObject({
      teamPairingId: plan.teamPairing[0].id,
      whitePlayerId: playerId(1),
      blackPlayerId: playerId(2),
    });
    expect(plan.excludedRound[0]).toMatchObject({ roundId: round.id, playerId: playerId(3) });
    // The online games hang on the restored pairing / board of their round.
    expect(plan.onlineGame.map((g) => [g.tournamentId, g.roundId, g.pairingId, g.boardPairingId])).toEqual([
      ["NEW", round.id, plan.pairing[0].id, undefined],
      ["NEW", round.id, undefined, plan.boardPairing[0].id],
    ]);
    expect(plan.registration[0].playerId).toBe(playerId(1));
    expect(plan.teamRegistration[0].teamId).toBe(teamId(1));
    expect(plan.checkIn[0].playerId).toBe(playerId(2));
    expect(plan.forbiddenPair[0]).toMatchObject({ player1Id: playerId(1), player2Id: playerId(3) });
  });

  test("the export validates and names the tournament it was taken of", async () => {
    const { backup } = await roundTrip({ sameTournament: true, existingUserIds: new Set() });
    expect(backup.tournament.id).toBe("T");
    expect(backup.rounds[0].wamPhase).toBe("Round.wamPhase#1");
    expect(backup.players[0].subgroupName).toBe("Juniors");
  });
});

describe("the user-link rule", () => {
  test("onto the same tournament: profile links of existing users and claim codes come back", async () => {
    const { plan } = await roundTrip({ sameTournament: true, existingUserIds: new Set(["U1", "U3"]) });
    expect(plan.player.map((p) => p.userId)).toEqual(["U1", null, "U3"]);
    expect(plan.player[0].claimCode).toBe("Player.claimCode#1");
    expect(plan.registration[0].playerData).toEqual({ name: "A", _userId: "U1" });
    expect(plan.registration[0].registeredByUserId).toBe("U3");
  });

  test("anywhere else (import, another tournament): no profile link, no claim code, no registrant account; e-mail stays", async () => {
    const { plan } = await roundTrip({ sameTournament: false, existingUserIds: new Set(["U1", "U2", "U3"]) });
    for (const p of plan.player) {
      expect(p).not.toHaveProperty("userId");
      expect(p).not.toHaveProperty("claimCode");
      expect(p.email).toMatch(/^Player\.email#/);
    }
    expect(plan.registration[0].playerData).toEqual({ name: "A" });
    expect(plan.teamRegistration[0].teamData).toEqual({ name: "Team" });
  });
});

describe("the league-club link of a team (Team.leagueClubId)", () => {
  test("onto the same tournament: kept while the club exists, empty once it was deleted", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(sourceTournament() as never);
    const backup = JSON.parse(JSON.stringify(await buildBackupJson("T")));
    const ctx = { sameTournament: true, existingUserIds: new Set<string>() };
    const kept = planBackupRows("NEW", backup, { ...ctx, existingLeagueClubIds: new Set([backup.teams[0].leagueClubId]) });
    expect(kept.team[0].leagueClubId).toBe(backup.teams[0].leagueClubId);
    const gone = planBackupRows("NEW", backup, { ...ctx, existingLeagueClubIds: new Set() });
    expect(gone.team.map((t) => t.leagueClubId)).toEqual(gone.team.map(() => null));
    expect(gone.team[0].clubTeamNumber).toBe(backup.teams[0].clubTeamNumber);
  });

  test("anywhere else: no club link (the number travels)", async () => {
    const { plan, backup } = await roundTrip({ sameTournament: false, existingUserIds: new Set() });
    for (const t of plan.team) expect(t).not.toHaveProperty("leagueClubId");
    expect(plan.team[0].clubTeamNumber).toBe(backup.teams[0].clubTeamNumber);
  });
});

describe("an older backup still restores", () => {
  test("sections and columns it lacks are left to the column defaults", () => {
    const legacy = {
      version: "1.0",
      exportedAt: "2025-01-01T00:00:00.000Z",
      tournament: { name: "Old", type: "SWISS", status: "IN_PROGRESS", timeControlType: "STANDARD", rounds: 5, ratedFide: false, ratedNational: false, pointsForBye: 1 },
      players: [{ startingRank: 1, name: "A", ratingNational: 1500 }, { startingRank: 2, name: "B" }],
      rounds: [{ roundNumber: 1, status: "COMPLETED", pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "DRAW" }] }],
    };
    expect(backupSchema.safeParse(legacy).success).toBe(true);
    let n = 0;
    const plan = planBackupRows("NEW", legacy, { sameTournament: true, existingUserIds: new Set() }, () => `id${++n}`);
    expect(plan.player[1]).toEqual({ startingRank: 2, name: "B", id: plan.player[1].id, tournamentId: "NEW" });
    expect(plan.round[0]).not.toHaveProperty("wamPhase");
    expect(plan.round[0].stageId).toBeNull();
    expect(plan.round[0].koManualResolutions).toBe(Prisma.DbNull);
    expect(plan.pairing[0]).toMatchObject({ result: "DRAW", whitePlayerId: plan.player[0].id, blackPlayerId: plan.player[1].id });
    expect(plan.registration).toEqual([]);
    // Before online play: no game, no key — nothing to restore.
    expect(plan.onlineGame).toEqual([]);
    expect(plan.tournament.rrHostPlayerId).toBeNull();
  });
});

describe("online games in a backup (docs/plans/online-play.md, \"Saved games\")", () => {
  const game = (status: string) => ({
    status,
    startFen: "start",
    currentFen: "now",
    moves: "e2e4 e7e5",
    clocks: "899000 898000",
    ply: 2,
    whiteMs: 899000,
    blackMs: 898000,
    incrementMs: 10000,
    turnStartedAt: "2026-12-15T10:00:00.000Z",
    deadlineAt: "2026-12-15T10:14:59.000Z",
    drawOfferBy: "WHITE",
    termination: null,
    result: null,
    settledAt: null,
    version: 7,
    startedAt: "2026-12-15T09:59:00.000Z",
    finishedAt: null,
  });
  const backupWith = (onlineGame: Record<string, unknown>) => ({
    version: "1.1",
    exportedAt: "2026-12-15T11:00:00.000Z",
    tournament: { name: "Online", type: "SWISS", status: "IN_PROGRESS", timeControlType: "STANDARD", rounds: 5, ratedFide: false, ratedNational: false, pointsForBye: 1 },
    players: [{ startingRank: 1, name: "A" }, { startingRank: 2, name: "B" }],
    rounds: [{ roundNumber: 1, status: "PAIRED", pairings: [{ boardNumber: 1, whitePlayerRank: 1, blackPlayerRank: 2, result: "NOT_PLAYED", onlineGame }] }],
  });
  const plan = (data: Record<string, unknown>) => {
    expect(backupSchema.safeParse(data).success).toBe(true);
    let n = 0;
    return planBackupRows("NEW", data, { sameTournament: true, existingUserIds: new Set() }, () => `id${++n}`);
  };

  test.each(["ACTIVE", "PAUSED"])("a game %s when the backup was taken comes back ABORTED, its clock stopped", (status) => {
    const [restored] = plan(backupWith(game(status))).onlineGame;
    expect(restored).toMatchObject({
      status: "ABORTED",
      turnStartedAt: null,
      deadlineAt: null,
      drawOfferBy: null,
      // Everything played so far stays.
      moves: "e2e4 e7e5",
      clocks: "899000 898000",
      whiteMs: 899000,
      version: 7,
      settledAt: null,
    });
  });

  test("a finished game comes back as it is, settledAt included", () => {
    const finished = { ...game("FINISHED"), turnStartedAt: null, deadlineAt: null, drawOfferBy: null, termination: "RESIGN", result: "WHITE_WIN", settledAt: "2026-12-15T10:20:00.000Z", finishedAt: "2026-12-15T10:19:59.000Z" };
    const [restored] = plan(backupWith(finished)).onlineGame;
    expect(restored).toMatchObject({ status: "FINISHED", termination: "RESIGN", result: "WHITE_WIN", settledAt: "2026-12-15T10:20:00.000Z" });
  });

  test("the export nests a pairing's game and leaves the key out where there is none", async () => {
    const source = sourceTournament();
    (source.roundsList[0].pairings as Record<string, unknown>[]).push(row("Pairing", 2, { whitePlayerId: "P3", blackPlayerId: null, onlineGame: null }));
    vi.mocked(db.tournament.findUnique).mockResolvedValueOnce(source as never);
    const backup = JSON.parse(JSON.stringify(await buildBackupJson("T")));
    expect(backup.rounds[0].pairings[0].onlineGame.moves).toBe("OnlineGame.moves#1");
    expect(backup.rounds[0].pairings[0].onlineGame).not.toHaveProperty("id");
    expect(backup.rounds[0].pairings[0].onlineGame).not.toHaveProperty("pairingId");
    expect(backup.rounds[0].pairings[1]).not.toHaveProperty("onlineGame");
    expect(backup.rounds[0].teamPairings[0].boardPairings[0].onlineGame.moves).toBe("OnlineGame.moves#2");
  });

  test("the chat is not carried, with its reason", () => {
    expect(BACKUP_MODELS.OnlineChatMessage).toEqual({ notCarried: expect.stringContaining("chat") });
  });
});
