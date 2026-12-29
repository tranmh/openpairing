/**
 * Seed builders of the pairing-editor characterization
 * (`pairings-*.characterization.test.ts`, `team-pairings-*.characterization.test.ts`):
 * tournament `t1` owned by `u1`, players / teams with readable ids, one round
 * with its games or team matches.
 */
import { world, type Row } from "./harness";

export const T = "t1";

/** User `u1` (arbiter, owner of `t1`) and tournament `t1` of `type`. */
export function seedTournament(type: string, overrides: Row = {}): Row {
  world.seed("user", [{ id: "u1", role: "ARBITER", email: "u1@example.org", name: "Arbiter" }]);
  return world.seed("tournament", [
    { id: T, name: "Open", type, rounds: 5, createdById: "u1", publicSlug: "open", status: "IN_PROGRESS", ...overrides },
  ])[0];
}

/** Players `p1…pN` of `t1` (`Player N`, starting rank N); `inactive` are withdrawn. */
export function seedPlayers(
  n: number,
  opts: { inactive?: string[]; groups?: Record<string, string>; tournamentId?: string; prefix?: string; extra?: Record<string, Row> } = {},
): Row[] {
  const prefix = opts.prefix ?? "p";
  return world.seed(
    "player",
    Array.from({ length: n }, (_, i) => {
      const id = `${prefix}${i + 1}`;
      const withdrawn = opts.inactive?.includes(id) ?? false;
      return {
        id,
        tournamentId: opts.tournamentId ?? T,
        name: `Player ${prefix}${i + 1}`,
        startingRank: i + 1,
        active: !withdrawn,
        ...(withdrawn ? { withdrawnAt: new Date(Date.UTC(2026, 0, 1)), withdrawnReason: "ill" } : {}),
        group: opts.groups?.[id] ?? null,
        ...(opts.extra?.[id] ?? {}),
      };
    }),
  );
}

/** `[id, board, white, black, result?, { slot, game }?]` */
export type GameSpec = [string, number, string, string | null, string?, { slot?: number; game?: number }?];

/** Round `r<roundNumber>` of `t1` with its games. */
export function seedRound(opts: {
  roundNumber?: number;
  status?: string;
  koBracketType?: string | null;
  koTiebreakStage?: string | null;
  koParentRoundNumber?: number | null;
  chess960Sp?: number | null;
  games?: GameSpec[];
}): Row {
  const roundNumber = opts.roundNumber ?? 1;
  const round = world.seed("round", [
    {
      id: `r${roundNumber}`,
      tournamentId: T,
      roundNumber,
      status: opts.status ?? "PAIRED",
      koBracketType: opts.koBracketType ?? null,
      koTiebreakStage: opts.koTiebreakStage ?? null,
      koParentRoundNumber: opts.koParentRoundNumber ?? null,
      chess960Sp: opts.chess960Sp ?? null,
    },
  ])[0];
  world.seed(
    "pairing",
    (opts.games ?? []).map(([id, boardNumber, white, black, result, ko]) => ({
      id,
      roundId: round.id,
      boardNumber,
      whitePlayerId: white,
      blackPlayerId: black,
      result: result ?? (black === null ? "BYE" : "NOT_PLAYED"),
      koBracketSlot: ko?.slot ?? null,
      koMatchNumber: ko?.game ?? null,
    })),
  );
  return round;
}

/** Event `e1` holding `t1` and a sibling tournament `t2` (players `q…`). */
export function seedEventSibling(): void {
  world.seed("event", [{ id: "e1", name: "Festival", publicSlug: "festival", createdById: "u1" }]);
  world.get("tournament", T)!.eventId = "e1";
  world.seed("tournament", [
    { id: "t2", name: "Rapid", type: "SWISS", createdById: "u1", publicSlug: "rapid", eventId: "e1" },
  ]);
}

/**
 * Teams `A…` of `t1` with `members` players each (`A1`, `A2`, … on boards
 * 1, 2, …); `inactive` teams are withdrawn, `inactivePlayers` sit out.
 */
export function seedTeams(
  names: string[],
  members: number,
  opts: { inactive?: string[]; inactivePlayers?: string[] } = {},
): void {
  names.forEach((name, i) => {
    world.seed("team", [
      { id: name, tournamentId: T, name: `Team ${name}`, startingRank: i + 1, active: !opts.inactive?.includes(name) },
    ]);
    for (let b = 1; b <= members; b++) {
      const pid = `${name}${b}`;
      world.seed("player", [
        { id: pid, tournamentId: T, name: `Player ${pid}`, startingRank: i * members + b, active: !opts.inactivePlayers?.includes(pid) },
      ]);
      world.seed("teamMember", [{ id: `m-${pid}`, playerId: pid, teamId: name, boardNumber: b }]);
    }
  });
}

/** `[id, matchNumber, home, away, { slot, game, boards: [result…] }?]` */
export type MatchSpec = [string, number, string, string | null, { slot?: number; game?: number; results?: string[] }?];

/**
 * Round `r<roundNumber>` of `t1` with its team matches; each match gets one
 * board per home member (`<id>-b<n>`), the home player white on odd boards.
 */
export function seedTeamRound(opts: {
  roundNumber?: number;
  status?: string;
  koBracketType?: string | null;
  boards?: number;
  matches?: MatchSpec[];
}): Row {
  const roundNumber = opts.roundNumber ?? 1;
  const boards = opts.boards ?? 2;
  const round = world.seed("round", [
    {
      id: `r${roundNumber}`,
      tournamentId: T,
      roundNumber,
      status: opts.status ?? "PAIRED",
      koBracketType: opts.koBracketType ?? null,
    },
  ])[0];
  for (const [id, matchNumber, home, away, extra] of opts.matches ?? []) {
    world.seed("teamPairing", [
      {
        id,
        roundId: round.id,
        matchNumber,
        homeTeamId: home,
        awayTeamId: away,
        koBracketSlot: extra?.slot ?? null,
        koMatchNumber: extra?.game ?? null,
      },
    ]);
    for (let b = 1; b <= boards; b++) {
      const homeWhite = b % 2 === 1;
      const hp = `${home}${b}`;
      const ap = away ? `${away}${b}` : null;
      world.seed("boardPairing", [
        {
          id: `${id}-b${b}`,
          teamPairingId: id,
          boardNumber: b,
          whitePlayerId: ap && !homeWhite ? ap : hp,
          blackPlayerId: ap ? (homeWhite ? ap : hp) : null,
          result: extra?.results?.[b - 1] ?? (ap ? "NOT_PLAYED" : "BYE"),
          whiteIsHome: ap ? homeWhite : true,
        },
      ]);
    }
  }
  return round;
}

/** The audit entries of `type` in a trace, parsed: `{ tx, args }`. */
export function auditsOf(log: readonly string[], type: string): { tx: boolean; args: Row }[] {
  return log
    .filter((l) => l.startsWith("logAudit ("))
    .map((l) => ({ tx: l.startsWith("logAudit (tx)"), args: (JSON.parse(l.slice(l.indexOf("["))) as Row[])[0] }))
    .filter((a) => a.args.type === type);
}

/** Index of the first line starting with `prefix` (-1 when none). */
export function indexOfLine(log: readonly string[], prefix: string): number {
  return log.findIndex((l) => l.startsWith(prefix));
}

/** True when no write (and no audit) happened: the request was refused before. */
export function nothingWritten(log: readonly string[]): boolean {
  return !log.some(
    (l) =>
      /^(db|tx)\.\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/.test(l) ||
      l.startsWith("logAudit") ||
      l.startsWith("createAutoBackup"),
  );
}
