/**
 * Seed builders of the rounds PATCH / DELETE and regenerate characterization
 * (`round-*.characterization.test.ts`, `regenerate-*.characterization.test.ts`).
 *
 * One tournament `t1` owned by `u1` (ARBITER); `u2` is an OPERATIONS
 * collaborator. Players `p1…pn` (starting rank n, rating 2100 - 10·n);
 * teams `T1…Tn` with their own players `T<k>b<board>`.
 */
import { world, type Row } from "./harness";

export type GameRow = [id: string, white: string, black: string | null, result?: string, extra?: Row];

export function seedTournament(type: string, extra: Row = {}): Row {
  world.seed("user", [
    { id: "u1", role: "ARBITER", email: "owner@example.org", name: "Owner" },
    { id: "u2", role: "ARBITER", email: "ops@example.org", name: "Ops" },
  ]);
  const [t] = world.seed("tournament", [
    {
      id: "t1",
      name: "Characterization Open",
      type,
      rounds: 5,
      createdById: "u1",
      publicSlug: "characterization-open",
      status: "IN_PROGRESS",
      ...extra,
    },
  ]);
  world.seed("tournamentCollaborator", [{ id: "c-ops", tournamentId: "t1", userId: "u2", permission: "OPERATIONS" }]);
  return t;
}

export function seedPlayers(n: number, extra: (i: number) => Row = () => ({})): Row[] {
  return world.seed(
    "player",
    Array.from({ length: n }, (_, k) => {
      const i = k + 1;
      return {
        id: `p${i}`,
        tournamentId: "t1",
        name: `Player ${i}`,
        startingRank: i,
        ratingNational: 2100 - 10 * i,
        ...extra(i),
      };
    }),
  );
}

export function seedRound(round: Row & { id: string; roundNumber: number }, games: GameRow[] = []): Row {
  const [r] = world.seed("round", [{ tournamentId: "t1", status: "PAIRED", ...round }]);
  world.seed(
    "pairing",
    games.map(([id, white, black, result, extra], i) => ({
      id,
      roundId: round.id,
      boardNumber: i + 1,
      whitePlayerId: white,
      blackPlayerId: black,
      result: result ?? (black === null ? "BYE" : "NOT_PLAYED"),
      ...(extra ?? {}),
    })),
  );
  return r;
}

/** Teams `T1…Tn`, `boards` players each (`T<k>b<board>`), rostered in board order. */
export function seedTeams(n: number, boards: number): void {
  for (let k = 1; k <= n; k++) {
    world.seed("team", [{ id: `T${k}`, tournamentId: "t1", name: `Team ${k}`, startingRank: k }]);
    for (let b = 1; b <= boards; b++) {
      const id = `T${k}b${b}`;
      world.seed("player", [
        { id, tournamentId: "t1", name: `Team ${k} board ${b}`, startingRank: (k - 1) * boards + b, ratingNational: 2000 - 10 * b },
      ]);
      world.seed("teamMember", [{ id: `m-${id}`, teamId: `T${k}`, playerId: id, boardNumber: b }]);
    }
  }
}

export interface MatchSeed {
  id: string;
  home: string;
  away: string | null;
  matchNumber?: number;
  extra?: Row;
  /** Board results in board order (`NOT_PLAYED` when missing); home has white on odd boards. */
  results?: string[];
  boards?: number;
}

/** A team round: one TeamPairing per match and its boards (`<match>-b<n>`). */
export function seedTeamRound(round: Row & { id: string; roundNumber: number }, matches: MatchSeed[]): Row {
  const [r] = world.seed("round", [{ tournamentId: "t1", status: "PAIRED", ...round }]);
  matches.forEach((m, i) => {
    world.seed("teamPairing", [
      {
        id: m.id,
        roundId: round.id,
        homeTeamId: m.home,
        awayTeamId: m.away,
        matchNumber: m.matchNumber ?? i + 1,
        ...(m.extra ?? {}),
      },
    ]);
    const boards = m.boards ?? 2;
    for (let b = 1; b <= boards; b++) {
      const homeWhite = b % 2 === 1;
      const home = `${m.home}b${b}`;
      const away = m.away ? `${m.away}b${b}` : null;
      world.seed("boardPairing", [
        {
          id: `${m.id}-b${b}`,
          teamPairingId: m.id,
          boardNumber: b,
          whitePlayerId: m.away && !homeWhite ? away : home,
          blackPlayerId: m.away ? (homeWhite ? away : home) : null,
          whiteIsHome: m.away ? homeWhite : true,
          result: m.results?.[b - 1] ?? (m.away ? "NOT_PLAYED" : "BYE"),
        },
      ]);
    }
  });
  return r;
}
