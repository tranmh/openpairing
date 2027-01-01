/**
 * An in-memory tournament for the arbiter-case suites of result entry, force-
 * complete, reopen, lineup edits and round deletion: rounds, games, team
 * matches and their boards, with a transaction client that answers the
 * statements those writers issue (the row locks through `$queryRaw`, the
 * Prisma model calls they use). Rows are mutated in place, so a test reads
 * the tournament as the arbiter would see it after the request.
 *
 * Not a Prisma emulation: only the `where` shapes the writers under test
 * send are understood; anything else throws, so a new statement shape fails
 * loudly instead of silently matching everything.
 */
import type { GameResult, Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";

export interface FRound {
  id: string;
  tournamentId: string;
  roundNumber: number;
  status: RoundStatus;
  stageId: string | null;
  pairingSystem: string | null;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: "RAPID" | "BLITZ" | "ARMAGEDDON" | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  wamPhase: string | null;
}

export interface FGame {
  id: string;
  roundId: string;
  result: GameResult;
  whitePlayerId: string;
  blackPlayerId: string | null;
  boardNumber: number;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

export interface FTeamPairing {
  id: string;
  roundId: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
}

export interface FBoard {
  id: string;
  teamPairingId: string;
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  whiteIsHome: boolean | null;
}

export interface FWorld {
  tournament: { id: string; type: TournamentType; status: string; completedAt: Date | null };
  rounds: FRound[];
  games: FGame[];
  teamPairings: FTeamPairing[];
  boards: FBoard[];
  /** Team id → its roster (player ids). */
  members: Record<string, string[]>;
  /** Online games (online play): the round they belong to and their status. */
  onlineGames: { id: string; roundId: string; status: string }[];
  /** Every statement, `model.method` or `lock:<table>`, in order. */
  log: string[];
}

export function world(type: TournamentType, over: Partial<FWorld> = {}): FWorld {
  return {
    tournament: { id: "t1", type, status: "IN_PROGRESS", completedAt: null },
    rounds: [],
    games: [],
    teamPairings: [],
    boards: [],
    members: {},
    onlineGames: [],
    log: [],
    ...over,
  };
}

export function addRound(w: FWorld, n: number, over: Partial<FRound> = {}): FRound {
  const r: FRound = {
    id: `r${n}`,
    tournamentId: w.tournament.id,
    roundNumber: n,
    status: "PAIRED",
    stageId: null,
    pairingSystem: null,
    koBracketType: null,
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    wamPhase: null,
    ...over,
  };
  w.rounds.push(r);
  return r;
}

export function addGame(
  w: FWorld,
  round: FRound,
  id: string,
  white: string,
  black: string | null,
  over: Partial<FGame> = {},
): FGame {
  const g: FGame = {
    id,
    roundId: round.id,
    result: black === null ? "BYE" : "NOT_PLAYED",
    whitePlayerId: white,
    blackPlayerId: black,
    boardNumber: w.games.filter((x) => x.roundId === round.id).length + 1,
    koBracketSlot: null,
    koMatchNumber: null,
    ...over,
  };
  w.games.push(g);
  return g;
}

/**
 * A team match with `boards` boards between full rosters `<team>-1..n`;
 * board 1 white is home, colours alternate (the DSB default).
 */
export function addMatch(
  w: FWorld,
  round: FRound,
  id: string,
  home: string,
  away: string | null,
  boards: number,
  over: Partial<FTeamPairing> = {},
): FTeamPairing {
  w.members[home] ??= Array.from({ length: boards }, (_, i) => `${home}-${i + 1}`);
  if (away) w.members[away] ??= Array.from({ length: boards }, (_, i) => `${away}-${i + 1}`);
  const tp: FTeamPairing = {
    id,
    roundId: round.id,
    homeTeamId: home,
    awayTeamId: away,
    homeScore: 0,
    awayScore: 0,
    koBracketSlot: null,
    koMatchNumber: null,
    ...over,
  };
  w.teamPairings.push(tp);
  for (let b = 1; b <= boards; b++) {
    const h = `${home}-${b}`;
    if (away === null) {
      w.boards.push({ id: `${id}-b${b}`, teamPairingId: id, boardNumber: b, whitePlayerId: h, blackPlayerId: null, result: "BYE", whiteIsHome: true });
      continue;
    }
    const a = `${away}-${b}`;
    const homeWhite = b % 2 === 1;
    w.boards.push({
      id: `${id}-b${b}`,
      teamPairingId: id,
      boardNumber: b,
      whitePlayerId: homeWhite ? h : a,
      blackPlayerId: homeWhite ? a : h,
      result: "NOT_PLAYED",
      whiteIsHome: homeWhite,
    });
  }
  return tp;
}

const copy = <T>(x: T): T => ({ ...x });

function inFilter(value: string, f: unknown): boolean {
  if (f === undefined) return true;
  if (typeof f === "string") return value === f;
  if (f && typeof f === "object" && "in" in f) return (f as { in: string[] }).in.includes(value);
  if (f && typeof f === "object" && "not" in f) return value !== (f as { not: string }).not;
  if (f && typeof f === "object" && "notIn" in f) return !(f as { notIn: string[] }).notIn.includes(value);
  throw new Error(`fake tx: unsupported filter ${JSON.stringify(f)}`);
}

/** The transaction client over `w`. */
export function fakeTx(w: FWorld): Prisma.TransactionClient {
  const log = (s: string) => w.log.push(s);
  const boardsOf = (tpId: string) =>
    w.boards.filter((b) => b.teamPairingId === tpId).sort((a, b) => a.boardNumber - b.boardNumber).map(copy);
  const team = (id: string | null) => (id === null ? null : { id, members: (w.members[id] ?? []).map((playerId) => ({ playerId })) });
  const fullRound = (r: FRound) => ({
    ...r,
    pairings: w.games.filter((g) => g.roundId === r.id).map(copy),
    teamPairings: w.teamPairings
      .filter((tp) => tp.roundId === r.id)
      .map((tp) => ({ ...tp, boardPairings: boardsOf(tp.id) })),
  });
  const roundWhere = (r: FRound, where: Record<string, unknown>) =>
    inFilter(r.id, where.id) &&
    inFilter(r.tournamentId, where.tournamentId) &&
    (where.stageId === undefined || r.stageId === where.stageId) &&
    inFilter(r.status, where.status);

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "Round" WHERE "id"')) {
        log("lock:Round");
        const r = w.rounds.find((x) => x.id === values[0]);
        return r ? [{ status: r.status }] : [];
      }
      if (sql.includes('FROM "Round" WHERE "tournamentId"')) {
        log("lock:Rounds");
        return w.rounds
          .filter((r) => r.tournamentId === values[0])
          .sort((a, b) => a.roundNumber - b.roundNumber)
          .map((r) => ({ id: r.id }));
      }
      if (sql.includes('FROM "Tournament"')) {
        log("lock:Tournament");
        return w.tournament.id === values[0] ? [{ type: w.tournament.type }] : [];
      }
      throw new Error(`fake tx: unsupported raw query ${sql}`);
    },
    pairing: {
      findMany: async ({ where }: { where: { roundId: string | { in: string[] }; id?: unknown } }) => {
        log("pairing.findMany");
        // Several rounds (the later rounds of a changed knockout match): with the relations it asks for, none stored.
        const extra = typeof where.roundId === "string" ? {} : { onlineGame: null, broadcastGame: null, _count: { resultSubmissions: 0 } };
        return w.games.filter((g) => inFilter(g.roundId, where.roundId) && inFilter(g.id, where.id)).map((g) => ({ ...copy(g), ...extra }));
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        log("pairing.findUnique");
        const g = w.games.find((x) => x.id === where.id);
        return g ? copy(g) : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FGame> }) => {
        log("pairing.update");
        const g = w.games.find((x) => x.id === where.id);
        if (!g) throw new Error(`fake tx: no pairing ${where.id}`);
        Object.assign(g, data);
        return copy(g);
      },
      count: async ({ where }: { where: { roundId: string; result?: unknown } }) => {
        log("pairing.count");
        return w.games.filter((g) => g.roundId === where.roundId && inFilter(g.result, where.result)).length;
      },
    },
    // Team leagues: the world has no postponement request (the close of a
    // decided match's requests, `closeRequestsOfDecidedMatches`, finds none).
    postponementRequest: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    teamPairing: {
      findMany: async ({ where }: { where: { roundId?: string; id?: string } }) => {
        log("teamPairing.findMany");
        return w.teamPairings
          .filter((tp) => (where.roundId === undefined || tp.roundId === where.roundId) && (where.id === undefined || tp.id === where.id))
          .map((tp) => ({ ...tp, boardPairings: boardsOf(tp.id), homeTeam: team(tp.homeTeamId)!, awayTeam: team(tp.awayTeamId) }));
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FTeamPairing> }) => {
        log("teamPairing.update");
        const tp = w.teamPairings.find((x) => x.id === where.id);
        if (!tp) throw new Error(`fake tx: no team pairing ${where.id}`);
        Object.assign(tp, data);
        return copy(tp);
      },
    },
    boardPairing: {
      findMany: async ({ where }: { where: { teamPairingId?: string; teamPairing?: { roundId: string } } }) => {
        log("boardPairing.findMany");
        if (where.teamPairingId !== undefined) return boardsOf(where.teamPairingId);
        if (where.teamPairing) {
          const ids = new Set(w.teamPairings.filter((tp) => tp.roundId === where.teamPairing!.roundId).map((tp) => tp.id));
          return w.boards.filter((b) => ids.has(b.teamPairingId)).map(copy);
        }
        throw new Error("fake tx: unsupported boardPairing.findMany");
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FBoard> }) => {
        log("boardPairing.update");
        const b = w.boards.find((x) => x.id === where.id);
        if (!b) throw new Error(`fake tx: no board ${where.id}`);
        Object.assign(b, data);
        return copy(b);
      },
    },
    round: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        log("round.findUnique");
        const r = w.rounds.find((x) => x.id === where.id);
        return r ? fullRound(r) : null;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        log("round.findFirst");
        const rs = w.rounds.filter((r) => roundWhere(r, where)).sort((a, b) => b.roundNumber - a.roundNumber);
        return rs[0] ? copy(rs[0]) : null;
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        log("round.findMany");
        return w.rounds
          .filter((r) => roundWhere(r, where))
          .sort((a, b) => a.roundNumber - b.roundNumber)
          .map(fullRound);
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<FRound> }) => {
        log(`round.update:${data.status}`);
        const r = w.rounds.find((x) => x.id === where.id);
        if (!r) throw new Error(`fake tx: no round ${where.id}`);
        Object.assign(r, data);
        return copy(r);
      },
      delete: async ({ where }: { where: { id: string } }) => {
        log("round.delete");
        const r = w.rounds.find((x) => x.id === where.id);
        if (!r) throw new Error(`fake tx: no round ${where.id}`);
        cascadeDelete(w, [r.id]);
        return copy(r);
      },
      deleteMany: async ({ where }: { where: { tournamentId: string } }) => {
        log("round.deleteMany");
        const ids = w.rounds.filter((r) => r.tournamentId === where.tournamentId).map((r) => r.id);
        cascadeDelete(w, ids);
        return { count: ids.length };
      },
      count: async ({ where }: { where: { tournamentId: string; status?: { not: string } } }) => {
        log("round.count");
        return w.rounds.filter(
          (r) => r.tournamentId === where.tournamentId && (where.status === undefined || r.status !== where.status.not),
        ).length;
      },
    },
    tournament: {
      findUnique: async () => {
        log("tournament.findUnique");
        return { type: w.tournament.type };
      },
      update: async ({ data }: { data: { status: string; completedAt: Date | null } }) => {
        log(`tournament.update:${data.status}`);
        Object.assign(w.tournament, data);
        return copy(w.tournament);
      },
    },
    onlineGame: {
      count: async ({ where }: { where: { roundId?: string; tournamentId?: string; status?: unknown } }) => {
        log("onlineGame.count");
        const roundIds = new Set(
          w.rounds
            .filter((r) => (where.roundId === undefined || r.id === where.roundId) && (where.tournamentId === undefined || r.tournamentId === where.tournamentId))
            .map((r) => r.id),
        );
        return w.onlineGames.filter((g) => roundIds.has(g.roundId) && inFilter(g.status, where.status)).length;
      },
    },
    stage: {
      findUnique: async () => {
        log("stage.findUnique");
        return null;
      },
      findMany: async () => {
        log("stage.findMany");
        return [];
      },
    },
  };
  return tx as unknown as Prisma.TransactionClient;
}

function cascadeDelete(w: FWorld, roundIds: string[]) {
  const ids = new Set(roundIds);
  const tpIds = new Set(w.teamPairings.filter((tp) => ids.has(tp.roundId)).map((tp) => tp.id));
  w.rounds = w.rounds.filter((r) => !ids.has(r.id));
  w.games = w.games.filter((g) => !ids.has(g.roundId));
  w.teamPairings = w.teamPairings.filter((tp) => !tpIds.has(tp.id));
  w.boards = w.boards.filter((b) => !tpIds.has(b.teamPairingId));
  w.onlineGames = w.onlineGames.filter((g) => !ids.has(g.roundId));
}

/** The arbiter's view of a team match after a write. */
export function matchScore(w: FWorld, tpId: string): [number, number] {
  const tp = w.teamPairings.find((x) => x.id === tpId)!;
  return [tp.homeScore, tp.awayScore];
}

export function statusOf(w: FWorld, n: number): RoundStatus | undefined {
  return w.rounds.find((r) => r.roundNumber === n)?.status;
}
