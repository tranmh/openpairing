/**
 * In-memory team round for characterization tests of the routes that write
 * board results (rounds PATCH, dispute PATCH). Wired into the statement
 * recorder (`tx-recorder.ts`), it answers exactly the Prisma calls those routes
 * make — team pairings with boards and rosters, board reads by id / team
 * pairing / round, and the board / team-pairing / round updates — and applies
 * the writes, so the match scores a test asserts are computed by the route's
 * own code from the state it just wrote.
 */
import type { recorder as Recorder } from "./tx-recorder";

export interface BoardSpec {
  id: string;
  boardNumber: number;
  white: string;
  /** null = bye board (a team that drew the bye). */
  black: string | null;
  result: string;
}

export interface TeamPairingSpec {
  id: string;
  home: { id: string; members: string[] };
  /** null = bye team pairing. */
  away: { id: string; members: string[] } | null;
  boards: BoardSpec[];
  homeScore?: number;
  awayScore?: number;
}

export interface TeamRoundStore {
  round: { id: string; roundNumber: number; status: string; koTiebreakStage: null; pairings: never[] };
  teamPairings: (TeamPairingSpec & { homeScore: number; awayScore: number })[];
  /** Current result of every board, by id. */
  results(): Record<string, string>;
  /** Current [home, away] score of every team pairing, by id. */
  scores(): Record<string, [number, number]>;
}

export function createTeamRoundStore(spec: {
  roundId?: string;
  roundNumber?: number;
  status: string;
  teamPairings: TeamPairingSpec[];
}): TeamRoundStore {
  const teamPairings = spec.teamPairings.map((tp) => ({
    ...tp,
    boards: tp.boards.map((b) => ({ ...b })),
    homeScore: tp.homeScore ?? 0,
    awayScore: tp.awayScore ?? 0,
  }));
  return {
    round: {
      id: spec.roundId ?? "round-1",
      roundNumber: spec.roundNumber ?? 1,
      status: spec.status,
      koTiebreakStage: null,
      pairings: [],
    },
    teamPairings,
    results() {
      return Object.fromEntries(
        teamPairings.flatMap((tp) => tp.boards.map((b) => [b.id, b.result])),
      );
    },
    scores() {
      return Object.fromEntries(
        teamPairings.map((tp) => [tp.id, [tp.homeScore, tp.awayScore] as [number, number]]),
      );
    },
  };
}

function boardRow(tpId: string, b: BoardSpec) {
  return {
    id: b.id,
    teamPairingId: tpId,
    boardNumber: b.boardNumber,
    whitePlayerId: b.white,
    blackPlayerId: b.black,
    result: b.result,
  };
}

type Where = Record<string, unknown> | undefined;

/** Register the store's handlers on the recorder (any scope: db and tx). */
export function wireTeamRoundStore(recorder: typeof Recorder, store: TeamRoundStore): void {
  // The round row lock (lockRound) answers the round's current status.
  recorder.on("tx.$queryRaw", () => [{ status: store.round.status }]);
  const allBoards = () =>
    store.teamPairings.flatMap((tp) => tp.boards.map((b) => ({ tp, b })));

  recorder.on("teamPairing.findMany", (args) => {
    const where = (args as { where?: Where }).where ?? {};
    return store.teamPairings
      .filter((tp) => where.id === undefined || where.id === tp.id)
      .filter(() => where.roundId === undefined || where.roundId === store.round.id)
      .map((tp) => ({
        id: tp.id,
        roundId: store.round.id,
        homeTeamId: tp.home.id,
        awayTeamId: tp.away?.id ?? null,
        homeScore: tp.homeScore,
        awayScore: tp.awayScore,
        boardPairings: tp.boards.map((b) => boardRow(tp.id, b)),
        homeTeam: { id: tp.home.id, members: tp.home.members.map((playerId) => ({ playerId })) },
        awayTeam: tp.away
          ? { id: tp.away.id, members: tp.away.members.map((playerId) => ({ playerId })) }
          : null,
      }));
  });

  recorder.on("boardPairing.findMany", (args) => {
    const where = (args as { where?: Where }).where ?? {};
    let rows = allBoards();
    const idIn = (where.id as { in?: string[] } | undefined)?.in;
    if (idIn) rows = rows.filter(({ b }) => idIn.includes(b.id));
    if (where.teamPairingId !== undefined) {
      rows = rows.filter(({ tp }) => tp.id === where.teamPairingId);
    }
    const roundFilter = (where.teamPairing as { roundId?: string } | undefined)?.roundId;
    if (roundFilter !== undefined) {
      rows = roundFilter === store.round.id ? rows : [];
    }
    return rows.map(({ tp, b }) => boardRow(tp.id, b));
  });

  recorder.on("boardPairing.update", (args) => {
    const { where, data } = args as {
      where: { id: string };
      data: { result?: string; whitePlayerId?: string; blackPlayerId?: string };
    };
    const hit = allBoards().find(({ b }) => b.id === where.id);
    if (!hit) throw new Error(`boardPairing ${where.id} not found`);
    if (data.result !== undefined) hit.b.result = data.result;
    if (data.whitePlayerId !== undefined) hit.b.white = data.whitePlayerId;
    if (data.blackPlayerId !== undefined) hit.b.black = data.blackPlayerId;
    return boardRow(hit.tp.id, hit.b);
  });

  recorder.on("teamPairing.update", (args) => {
    const { where, data } = args as {
      where: { id: string };
      data: { homeScore: number; awayScore: number };
    };
    const tp = store.teamPairings.find((t) => t.id === where.id);
    if (!tp) throw new Error(`teamPairing ${where.id} not found`);
    tp.homeScore = data.homeScore;
    tp.awayScore = data.awayScore;
    return tp;
  });

  recorder.on("round.update", (args) => {
    const { data } = args as { data: { status: string } };
    store.round.status = data.status;
    return store.round;
  });
}
