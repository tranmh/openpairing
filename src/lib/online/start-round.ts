// Online play (docs/plans/online-play.md): the arbiter starts a round — one
// ACTIVE game per playable pairing / board pairing, White's clock running at
// once. Games are created here, not at pairing generation, so pairings stay
// editable until the start.
//
// Lock order: the Round row first (`lockRound`), then the rows under it
// (OnlineGame, BroadcastGame), the ONLINE source last.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { resolveChess960Sp, type Chess960TournamentFields } from "@/lib/chess960/resolve";
import { lockRound } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { deadlineOf, initialClock } from "./clock";
import { publishGame } from "./hub";
import { bumpBroadcastRevision, mirrorGame } from "./mirror";
import { startFenFor } from "./rules";
import { GAME_INCLUDE, toView, type GameRow } from "./store";

type Tx = Prisma.TransactionClient;
type Client = Pick<Prisma.TransactionClient, "pairing" | "boardPairing" | "onlineGame">;

export type StartRefusal = "ONLINE_PLAY_OFF" | "ROUND_NOT_STARTABLE" | "ROUND_GONE";
export type StartResult = { ok: true; started: number } | { ok: false; code: StartRefusal };

/** One board: restart just this pairing or board pairing. */
export type StartOnly = { pairingId?: string; boardPairingId?: string };

/** A pairing / board pairing as the start reads it. */
interface Candidate {
  id: string;
  result: string;
  whitePlayerId: string;
  blackPlayerId: string | null;
  chess960Sp: number | null;
  onlineGame: { id: string; status: string; settledAt: Date | null } | null;
}

const CANDIDATE_SELECT = {
  id: true,
  result: true,
  whitePlayerId: true,
  blackPlayerId: true,
  chess960Sp: true,
  onlineGame: { select: { id: true, status: true, settledAt: true } },
} as const;

/** The game statuses whose players sit at a board right now. */
const RUNNING_STATUSES = ["ACTIVE", "PAUSED"] as const;

/**
 * A board gets a (new) game when it has an opponent, no result yet, and no
 * game or only one that is over: aborted, or finished and settled (its
 * result was refused or cleared since).
 */
export function isStartable(candidate: Candidate): boolean {
  if (candidate.blackPlayerId === null || candidate.result !== "NOT_PLAYED") return false;
  const game = candidate.onlineGame;
  if (!game) return true;
  return game.status === "ABORTED" || (game.status === "FINISHED" && game.settledAt !== null);
}

/**
 * One game at a time per player. Walking the candidates in their order, a
 * startable one is taken unless one of its players is `busy` (in an ACTIVE /
 * PAUSED game of the tournament, any round) or was given a game earlier in
 * this walk. So the games of a knockout match with several games (one round,
 * one row per game) start one after the other: game 1 first, the next one
 * when the arbiter starts again after it finished. A later game of a match
 * already decided stays startable — the arbiter's call.
 */
export function selectStartable<C extends Candidate>(ordered: readonly C[], busy: ReadonlySet<string>): C[] {
  const taken = new Set(busy);
  const picked: C[] = [];
  for (const candidate of ordered) {
    if (!isStartable(candidate)) continue;
    const players = [candidate.whitePlayerId, candidate.blackPlayerId].filter((id): id is string => id !== null);
    if (players.some((id) => taken.has(id))) continue;
    for (const id of players) taken.add(id);
    picked.push(candidate);
  }
  return picked;
}

/** The players of the tournament's ACTIVE / PAUSED games (every round). */
async function loadBusyPlayers(client: Client, tournamentId: string): Promise<Set<string>> {
  const seat = { select: { whitePlayerId: true, blackPlayerId: true } } as const;
  const games = await client.onlineGame.findMany({
    where: { tournamentId, status: { in: [...RUNNING_STATUSES] } },
    select: { pairing: seat, boardPairing: seat },
  });
  const busy = new Set<string>();
  for (const game of games) {
    const row = game.pairing ?? game.boardPairing;
    if (!row) continue;
    busy.add(row.whitePlayerId);
    if (row.blackPlayerId) busy.add(row.blackPlayerId);
  }
  return busy;
}

/** Game 1 of every match before game 2 (`koMatchNumber`; a row without one is game 1). */
const byGameOfMatch = (a: number | null, b: number | null) => (a ?? 1) - (b ?? 1);

/**
 * The round's candidates in start order: individual — by game of the match
 * (knockout `koMatchNumber`), then board; team — by game of the match (the
 * tiebreak team matches' `koMatchNumber`), then match order, then board.
 */
async function loadCandidates(
  client: Client,
  roundId: string,
  only?: StartOnly,
): Promise<(Candidate & { kind: "pairing" | "board" })[]> {
  const wantPairings = !only?.boardPairingId;
  const wantBoards = !only?.pairingId;
  // One after the other: inside a transaction the statements run in order anyway.
  const pairings = wantPairings
    ? await client.pairing.findMany({
        where: { roundId, ...(only?.pairingId ? { id: only.pairingId } : {}) },
        select: { ...CANDIDATE_SELECT, koMatchNumber: true },
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
      })
    : [];
  const boards = wantBoards
    ? await client.boardPairing.findMany({
        where: { teamPairing: { roundId }, ...(only?.boardPairingId ? { id: only.boardPairingId } : {}) },
        select: { ...CANDIDATE_SELECT, teamPairing: { select: { koMatchNumber: true } } },
        orderBy: [{ teamPairing: { matchNumber: "asc" } }, { teamPairing: { id: "asc" } }, { boardNumber: "asc" }],
      })
    : [];
  // Array sort is stable: the query's order stays within one game number.
  const orderedPairings = [...pairings].sort((a, b) => byGameOfMatch(a.koMatchNumber, b.koMatchNumber));
  const orderedBoards = [...boards].sort((a, b) =>
    byGameOfMatch(a.teamPairing?.koMatchNumber ?? null, b.teamPairing?.koMatchNumber ?? null),
  );
  return [
    ...orderedPairings.map((row) => ({ ...row, kind: "pairing" as const })),
    ...orderedBoards.map((row) => ({ ...row, kind: "board" as const })),
  ];
}

/** The candidates the start would (re)start, with the kind of row each is. */
async function pickStartable(client: Client, tournamentId: string, roundId: string, only?: StartOnly) {
  const candidates = await loadCandidates(client, roundId, only);
  const busy = await loadBusyPlayers(client, tournamentId);
  return selectStartable(candidates, busy);
}

/** How many boards of the round the start would (re)start (the arbiter overview). */
export async function countStartable(tournamentId: string, roundId: string): Promise<number> {
  return (await pickStartable(db, tournamentId, roundId)).length;
}

interface StartSettings extends Chess960TournamentFields {
  onlineBaseMinutes: number;
  onlineIncrementSeconds: number;
}

async function createGame(
  tx: Tx,
  input: {
    tournamentId: string;
    roundId: string;
    settings: StartSettings;
    round: { chess960Sp: number | null };
    candidate: Candidate;
    kind: "pairing" | "board";
    now: Date;
  },
): Promise<GameRow> {
  const { candidate, settings, now } = input;
  // A game that is over is replaced (its chat goes with it).
  if (candidate.onlineGame) await tx.onlineGame.delete({ where: { id: candidate.onlineGame.id } });
  const sp = resolveChess960Sp({ tournament: settings, round: input.round, game: candidate });
  const startFen = startFenFor(sp);
  const clock = initialClock(settings.onlineBaseMinutes, settings.onlineIncrementSeconds, now);
  const row = await tx.onlineGame.create({
    data: {
      tournamentId: input.tournamentId,
      roundId: input.roundId,
      ...(input.kind === "pairing" ? { pairingId: candidate.id } : { boardPairingId: candidate.id }),
      status: "ACTIVE",
      startFen,
      currentFen: startFen,
      whiteMs: clock.whiteMs,
      blackMs: clock.blackMs,
      incrementMs: clock.incrementMs,
      turnStartedAt: now,
      // Every start position (Chess960 too) has White to move.
      deadlineAt: deadlineOf(clock, "WHITE"),
      startedAt: now,
    },
    include: GAME_INCLUDE,
  });
  await mirrorGame(tx, row);
  return row;
}

/**
 * Starts the round's games (or, with `only`, one board's). Refuses a
 * tournament without online play, a round that is not paired yet or already
 * completed, and a round that is gone (or belongs to another tournament).
 */
export async function startOnlineGames(input: {
  tournamentId: string;
  roundId: string;
  only?: StartOnly;
  now: Date;
}): Promise<StartResult> {
  const { tournamentId, roundId, only, now } = input;
  const outcome = await db.$transaction(async (tx): Promise<{ ok: true; rows: GameRow[] } | { ok: false; code: StartRefusal }> => {
    const status = await lockRound(tx, roundId);
    if (status === null) return { ok: false, code: "ROUND_GONE" };
    const round = await tx.round.findUnique({
      where: { id: roundId },
      select: { tournamentId: true, chess960Sp: true },
    });
    if (!round || round.tournamentId !== tournamentId) return { ok: false, code: "ROUND_GONE" };
    const settings = await tx.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        onlinePlay: true,
        onlineBaseMinutes: true,
        onlineIncrementSeconds: true,
        chess960: true,
        chess960Mode: true,
        chess960Sp: true,
      },
    });
    if (!settings) return { ok: false, code: "ROUND_GONE" };
    // Read without locking the Tournament row (lock order: it comes last). Accepted race: a
    // round started in the instant online play is switched off; the settings PUT re-counts running games.
    if (!settings.onlinePlay) return { ok: false, code: "ONLINE_PLAY_OFF" };
    if (status === "PENDING" || status === "COMPLETED") return { ok: false, code: "ROUND_NOT_STARTABLE" };

    // Read under the round lock; a game of another round may finish meanwhile (it only frees a player).
    const picked = await pickStartable(tx, tournamentId, roundId, only);
    const rows: GameRow[] = [];
    const common = { tournamentId, roundId, settings, round, now };
    for (const candidate of picked) {
      rows.push(await createGame(tx, { ...common, candidate, kind: candidate.kind }));
    }
    return { ok: true, rows };
  }, ROUND_WRITE_TX);
  if (!outcome.ok) return outcome;

  if (outcome.rows.length > 0) {
    await bumpBroadcastRevision(tournamentId).catch((err) =>
      console.error("[online] broadcast revision bump failed for tournament", tournamentId, err),
    );
    for (const row of outcome.rows) publishGame(toView(row, now), tournamentId);
  }
  return { ok: true, started: outcome.rows.length };
}
