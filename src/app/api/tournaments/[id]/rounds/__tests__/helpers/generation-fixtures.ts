/**
 * Real-Postgres fixtures for round generation, shared by the generator
 * characterization and the pairing-preview integration tests
 * (docs/plans/arbiter-flexibility.md, Phase 5).
 *
 * Every scenario builds a tournament of one type in its setup state and the
 * tests drive POST /rounds against it; `normalizedState` reads back every row
 * a generator writes, by participant name instead of id, so two runs (today's
 * generator vs plan + persist, or a preview vs its commit) compare equal.
 */
import type { Prisma, TournamentType, StagePairingSystem } from "@/generated/prisma/client";
import type { db as Db } from "@/lib/db";

type Client = typeof Db;

export interface FixtureContext {
  db: Client;
  userId: string;
  run: string;
  tournamentIds: string[];
}

let seq = 0;

/** A tournament of `type` with its implicit stage (as the create route makes it). */
export async function createTournament(
  f: FixtureContext,
  type: TournamentType,
  data: Partial<Prisma.TournamentUncheckedCreateInput> = {},
) {
  seq += 1;
  const tournament = await f.db.tournament.create({
    data: {
      name: `${f.run} ${type} ${seq}`,
      publicSlug: `${f.run}-${seq}`.toLowerCase(),
      type,
      status: "SETUP",
      rounds: 5,
      createdById: f.userId,
      unratedHandling: "SORT_TO_END",
      ...data,
    },
  });
  f.tournamentIds.push(tournament.id);
  await f.db.stage.create({
    data: {
      tournamentId: tournament.id,
      index: 0,
      name: "",
      pairingSystem: type as StagePairingSystem,
      rounds: tournament.rounds,
      status: "PENDING",
      config: {},
    },
  });
  return tournament;
}

/** `count` players P1…Pn, ratings descending (starting rank = rating order). */
export async function addPlayers(
  f: FixtureContext,
  tournamentId: string,
  count: number,
  extra: (i: number) => Partial<Prisma.PlayerUncheckedCreateInput> = () => ({}),
) {
  const players = [];
  for (let i = 0; i < count; i++) {
    players.push(
      await f.db.player.create({
        data: {
          tournamentId,
          name: `P${i + 1}`,
          startingRank: i + 1,
          ratingNational: 2200 - i * 40,
          ...extra(i),
        },
      }),
    );
  }
  return players;
}

/** `count` teams T1…Tn of `boardCount` players each (team i: Ti.1 … Ti.b). */
export async function addTeams(f: FixtureContext, tournamentId: string, count: number, boardCount: number) {
  const teams = [];
  for (let i = 0; i < count; i++) {
    const team = await f.db.team.create({
      data: { tournamentId, name: `T${i + 1}`, startingRank: i + 1 },
    });
    for (let b = 0; b < boardCount; b++) {
      const player = await f.db.player.create({
        data: {
          tournamentId,
          name: `T${i + 1}.${b + 1}`,
          startingRank: i * boardCount + b + 1,
          ratingNational: 2200 - i * 60 - b * 10,
        },
      });
      await f.db.teamMember.create({ data: { teamId: team.id, playerId: player.id, boardNumber: b + 1 } });
    }
    teams.push(team);
  }
  return teams;
}

export type ResultRule = "white" | "black" | "draw";

/**
 * Enter a result for every open game of every PAIRED round and complete them.
 * Individual games: `rule` decides each game. Team matches: the home team wins
 * every board (`homeWins`), or every board is drawn.
 */
export async function playOpenRounds(
  f: FixtureContext,
  tournamentId: string,
  rule: ResultRule | ((ctx: { roundNumber: number; boardNumber: number; koBracketType: string | null }) => ResultRule) = "white",
) {
  const rounds = await f.db.round.findMany({
    where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS"] } },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: true,
      teamPairings: { include: { boardPairings: true, homeTeam: { include: { members: true } } } },
    },
  });
  const toResult = (r: ResultRule) => (r === "white" ? "WHITE_WIN" : r === "black" ? "BLACK_WIN" : "DRAW");
  for (const round of rounds) {
    for (const p of round.pairings) {
      if (p.blackPlayerId === null || p.result !== "NOT_PLAYED") continue;
      const r = typeof rule === "function"
        ? rule({ roundNumber: round.roundNumber, boardNumber: p.boardNumber, koBracketType: round.koBracketType })
        : rule;
      await f.db.pairing.update({ where: { id: p.id }, data: { result: toResult(r) } });
    }
    for (const tp of round.teamPairings) {
      if (tp.awayTeamId === null) continue;
      const homeIds = new Set(tp.homeTeam.members.map((m) => m.playerId));
      const draw = typeof rule !== "function" && rule === "draw";
      let home = 0;
      let away = 0;
      for (const bp of tp.boardPairings) {
        if (bp.blackPlayerId === null) continue;
        const result = draw ? "DRAW" : homeIds.has(bp.whitePlayerId) ? "WHITE_WIN" : "BLACK_WIN";
        if (draw) {
          home += 0.5;
          away += 0.5;
        } else {
          home += 1;
        }
        await f.db.boardPairing.update({ where: { id: bp.id }, data: { result } });
      }
      await f.db.teamPairing.update({ where: { id: tp.id }, data: { homeScore: home, awayScore: away } });
    }
    await f.db.round.update({ where: { id: round.id }, data: { status: "COMPLETED" } });
  }
}

/**
 * Every row a generator writes, keyed by names: the rounds with their
 * pairings / team matches / boards, the tournament's and the stage's columns
 * a generator touches, and the stage slots.
 */
export async function normalizedState(f: FixtureContext, tournamentId: string) {
  const tournament = await f.db.tournament.findUniqueOrThrow({
    where: { id: tournamentId },
    select: { status: true, rounds: true, koTotalRounds: true },
  });
  const stages = await f.db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { index: true, status: true, rounds: true, pairingSystem: true },
  });
  const names = new Map<string, string>();
  for (const p of await f.db.player.findMany({ where: { tournamentId }, select: { id: true, name: true } })) {
    names.set(p.id, p.name);
  }
  for (const t of await f.db.team.findMany({ where: { tournamentId }, select: { id: true, name: true } })) {
    names.set(t.id, t.name);
  }
  const n = (id: string | null) => (id === null ? null : (names.get(id) ?? `?${id}`));
  const rounds = await f.db.round.findMany({
    where: { tournamentId },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: { orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }, { whitePlayerId: "asc" }] },
      teamPairings: {
        // The order every reader lists a round's matches in (src/lib/team/match-order.ts).
        orderBy: [{ matchNumber: "asc" }, { id: "asc" }],
        include: { boardPairings: { orderBy: { boardNumber: "asc" } } },
      },
      excludedRounds: { select: { playerId: true, status: true } },
    },
  });
  return {
    tournament,
    stages,
    rounds: rounds.map((r) => ({
      roundNumber: r.roundNumber,
      status: r.status,
      pairingSystem: r.pairingSystem,
      stageIndex: stages.length > 0 ? 0 : null,
      wamPhase: r.wamPhase,
      koBracketType: r.koBracketType,
      koRoundIndex: r.koRoundIndex,
      koTiebreakStage: r.koTiebreakStage,
      koParentRoundNumber: r.koParentRoundNumber,
      pairings: r.pairings.map((p) => ({
        board: p.boardNumber,
        white: n(p.whitePlayerId),
        black: n(p.blackPlayerId),
        result: p.result,
        isManual: p.isManual,
        koBracketSlot: p.koBracketSlot,
        koMatchNumber: p.koMatchNumber,
      })),
      teamPairings: r.teamPairings.map((tp) => ({
        home: n(tp.homeTeamId),
        away: n(tp.awayTeamId),
        homeScore: tp.homeScore,
        awayScore: tp.awayScore,
        isManual: tp.isManual,
        koBracketSlot: tp.koBracketSlot,
        koMatchNumber: tp.koMatchNumber,
        boards: tp.boardPairings.map((bp) => ({
          board: bp.boardNumber,
          white: n(bp.whitePlayerId),
          black: n(bp.blackPlayerId),
          result: bp.result,
        })),
      })),
      excluded: r.excludedRounds.map((e) => ({ player: n(e.playerId), status: e.status })),
    })),
  };
}

/** Delete every fixture tournament (rounds first: pairings cascade from them). */
export async function cleanupFixtures(f: FixtureContext) {
  if (f.tournamentIds.length === 0) return;
  await f.db.round.deleteMany({ where: { tournamentId: { in: f.tournamentIds } } });
  await f.db.tournament.deleteMany({ where: { id: { in: f.tournamentIds } } });
}

/** One generation scenario: a fixture and the generations / results played on it. */
export interface GenerationScenario {
  name: string;
  /** Builds the tournament; returns its id. */
  setup: (f: FixtureContext) => Promise<string>;
  /** Steps after setup: a generation (`generate`, optional query), or results entered. */
  steps: Array<{ generate: string } | { play: Parameters<typeof playOpenRounds>[2] }>;
}

const g = (query = "") => ({ generate: query });
const play = (rule: Parameters<typeof playOpenRounds>[2] = "white") => ({ play: rule });

/**
 * The scenarios of the characterization (every generator and its variants of
 * the seven types; placement / playoff pipeline stages are pinned by the
 * mocked stage-prelude.test.ts).
 */
export const GENERATION_SCENARIOS: GenerationScenario[] = [
  {
    name: "SWISS: round 1 with a bye, then round 2",
    setup: async (f) => {
      const t = await createTournament(f, "SWISS");
      await addPlayers(f, t.id, 5);
      return t.id;
    },
    steps: [g(), play("white"), g()],
  },
  {
    name: "SWISS: a PENDING placeholder with an approved exclusion (requested bye)",
    setup: async (f) => {
      const t = await createTournament(f, "SWISS");
      const players = await addPlayers(f, t.id, 5);
      const placeholder = await f.db.round.create({
        data: { tournamentId: t.id, roundNumber: 1, status: "PENDING" },
      });
      await f.db.excludedRound.create({
        data: { roundId: placeholder.id, playerId: players[4].id, status: "APPROVED" },
      });
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "SWISS: hand-made round",
    setup: async (f) => {
      const t = await createTournament(f, "SWISS");
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g("manual=1")],
  },
  {
    name: "SWISS_TEAM: round 1 with a team bye, then round 2",
    setup: async (f) => {
      const t = await createTournament(f, "SWISS_TEAM", { boardCount: 2 });
      await addTeams(f, t.id, 5, 2);
      return t.id;
    },
    steps: [g(), play("white"), g()],
  },
  {
    name: "ROUND_ROBIN standard: the whole schedule (odd field)",
    setup: async (f) => {
      const t = await createTournament(f, "ROUND_ROBIN");
      await addPlayers(f, t.id, 5);
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "ROUND_ROBIN scheveningen",
    setup: async (f) => {
      const t = await createTournament(f, "ROUND_ROBIN", { rrMode: "scheveningen" });
      await addPlayers(f, t.id, 4, (i) => ({ group: i < 2 ? "A" : "B" }));
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "ROUND_ROBIN simultaneous",
    setup: async (f) => {
      const t = await createTournament(f, "ROUND_ROBIN", { rrMode: "simultaneous" });
      const players = await addPlayers(f, t.id, 4);
      await f.db.tournament.update({ where: { id: t.id }, data: { rrHostPlayerId: players[0].id } });
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "ROUND_ROBIN manual: an empty round",
    setup: async (f) => {
      const t = await createTournament(f, "ROUND_ROBIN", { rrMode: "manual" });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "ROUND_ROBIN manual after a conversion: the round pre-filled with pairs not yet met",
    setup: async (f) => {
      const t = await createTournament(f, "ROUND_ROBIN", { rrMode: "manual", status: "IN_PROGRESS" });
      const [a, b, c, d, e] = await addPlayers(f, t.id, 5);
      const stage = await f.db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
      await f.db.stage.update({ where: { id: stage.id }, data: { status: "ACTIVE" } });
      const r1 = await f.db.round.create({
        data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id, pairingSystem: "SWISS" },
      });
      await f.db.pairing.createMany({
        data: [
          { roundId: r1.id, boardNumber: 1, whitePlayerId: a.id, blackPlayerId: d.id, result: "WHITE_WIN" },
          { roundId: r1.id, boardNumber: 2, whitePlayerId: c.id, blackPlayerId: b.id, result: "DRAW" },
          { roundId: r1.id, boardNumber: 3, whitePlayerId: e.id, blackPlayerId: null, result: "BYE" },
        ],
      });
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "RR_TEAM standard: the whole schedule",
    setup: async (f) => {
      const t = await createTournament(f, "RR_TEAM", { boardCount: 2 });
      await addTeams(f, t.id, 3, 2);
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "RR_TEAM manual after a conversion: the round pre-filled",
    setup: async (f) => {
      const t = await createTournament(f, "RR_TEAM", { boardCount: 2, rrMode: "manual", status: "IN_PROGRESS" });
      const [t1, t2, t3, t4] = await addTeams(f, t.id, 4, 2);
      const stage = await f.db.stage.findFirstOrThrow({ where: { tournamentId: t.id } });
      await f.db.stage.update({ where: { id: stage.id }, data: { status: "ACTIVE" } });
      const r1 = await f.db.round.create({
        data: { tournamentId: t.id, roundNumber: 1, status: "COMPLETED", stageId: stage.id, pairingSystem: "SWISS_TEAM" },
      });
      await f.db.teamPairing.create({ data: { roundId: r1.id, homeTeamId: t1.id, awayTeamId: t3.id, homeScore: 2, awayScore: 0, matchNumber: 1 } });
      await f.db.teamPairing.create({ data: { roundId: r1.id, homeTeamId: t2.id, awayTeamId: t4.id, homeScore: 1, awayScore: 1, matchNumber: 2 } });
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "WAM: the group phase",
    setup: async (f) => {
      const t = await createTournament(f, "WAM");
      await addPlayers(f, t.id, 7, (i) => ({ group: i % 2 === 0 ? "A" : "B" }));
      return t.id;
    },
    steps: [g()],
  },
  {
    name: "KNOCKOUT single: byes, semifinal, final with third place, decided",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
        koThirdPlaceMatch: true,
      });
      await addPlayers(f, t.id, 6);
      return t.id;
    },
    steps: [g(), play("white"), g(), play("white"), g(), play("white"), g()],
  },
  {
    name: "KNOCKOUT single: a drawn match opens a tiebreak sub-round",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
        koTiebreakPolicy: "BLITZ_ARMAGEDDON",
      });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g(), play(({ boardNumber }) => (boardNumber === 1 ? "draw" : "white")), g()],
  },
  {
    name: "KNOCKOUT single: a drawn match under MANUAL is KO_MATCH_TIED",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
      });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g(), play(({ boardNumber }) => (boardNumber === 1 ? "draw" : "white")), g()],
  },
  {
    name: "KNOCKOUT double elimination, single final",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: "SINGLE_FINAL",
        koSeedingMethod: "BY_RATING",
      });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g(), play("white"), g(), play("white"), g(), play("white"), g(), play("white"), g(), play("white"), g()],
  },
  {
    name: "KNOCKOUT double elimination, bracket reset",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: "BRACKET_RESET",
        koSeedingMethod: "BY_RATING",
      });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [
      g(), play("white"), g(), play("white"), g(), play("white"), g(), play("white"), g(),
      play("black"), g(), play("white"), g(),
    ],
  },
  {
    name: "KNOCKOUT double elimination: hand-made loser-bracket round",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT", {
        koBracketFormat: "DOUBLE_ELIMINATION",
        koGrandFinalMode: "SINGLE_FINAL",
        koSeedingMethod: "BY_RATING",
      });
      await addPlayers(f, t.id, 4);
      return t.id;
    },
    steps: [g(), play("white"), g("manual=1&bracket=LOSER")],
  },
  {
    name: "KNOCKOUT_TEAM: a bye, the final, decided",
    setup: async (f) => {
      const t = await createTournament(f, "KNOCKOUT_TEAM", {
        boardCount: 2,
        koBracketFormat: "SINGLE_ELIMINATION",
        koSeedingMethod: "BY_RATING",
      });
      await addTeams(f, t.id, 3, 2);
      return t.id;
    },
    steps: [g(), play("white"), g(), play("white"), g()],
  },
];
