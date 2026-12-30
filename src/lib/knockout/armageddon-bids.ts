/**
 * The stored bids of the Armageddon games (rules: ./armageddon-bid.ts): what
 * the arbiter and the two players may see, and the writer both routes use.
 * An amount is secret until both have bid; before that only "has bid" is told.
 */
import { randomInt } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { lockRound } from "@/lib/rounds/lock";
import { bidOutcome, isBidAllowed, type BidOutcome } from "./armageddon-bid";

/** One Armageddon game with bidding, as a page shows it. */
export interface BiddingGame {
  pairingId: string;
  maxSeconds: number;
  /** No more bids: a result is entered or both have bid. */
  closed: boolean;
  /** Player ids that have bid. */
  placedBy: string[];
  /** Once both have bid. */
  outcome: (BidOutcome & { bids: { playerId: string; seconds: number }[] }) | null;
}

const GAME = {
  id: true,
  result: true,
  whitePlayerId: true,
  blackPlayerId: true,
  armageddonBids: { select: { playerId: true, seconds: true } },
} as const satisfies Prisma.PairingSelect;

type GameRow = Prisma.PairingGetPayload<{ select: typeof GAME }>;

function biddingGame(g: GameRow, maxSeconds: number): BiddingGame {
  const bids = g.armageddonBids;
  const black = bids.find((b) => b.playerId === g.blackPlayerId);
  // The colours were set when the second bid came in.
  const complete = bids.length === 2 && black !== undefined;
  return {
    pairingId: g.id,
    maxSeconds,
    closed: g.result !== "NOT_PLAYED" || complete,
    placedBy: bids.map((b) => b.playerId),
    outcome: complete ? { blackPlayerId: black.playerId, blackSeconds: black.seconds, byLot: bids[0].seconds === bids[1].seconds, bids } : null,
  };
}

/** The tournament's Armageddon games of players, by pairing id; empty while bidding is off. */
export async function loadBiddingGames(tournamentId: string): Promise<Record<string, BiddingGame>> {
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { koArmageddonBidding: true, koArmageddonMaxSeconds: true },
  });
  if (!tournament?.koArmageddonBidding) return {};
  const games = await db.pairing.findMany({
    where: { round: { tournamentId, koTiebreakStage: "ARMAGEDDON" }, blackPlayerId: { not: null } },
    select: GAME,
  });
  return Object.fromEntries(games.map((g) => [g.id, biddingGame(g, tournament.koArmageddonMaxSeconds)]));
}

/** A player's own open or just settled game: what their page shows. */
export interface MyBiddingGame {
  pairingId: string;
  me: { id: string; name: string };
  opponent: string;
  maxSeconds: number;
  /** The own bid; it may be changed until the opponent has bid. */
  myBid: number | null;
  opponentHasBid: boolean;
  outcome: { iHaveBlack: boolean; blackSeconds: number; byLot: boolean } | null;
}

/** The Armageddon games without a result of these Player rows (the visitor's). */
export async function loadMyBiddingGames(tournamentId: string, playerIds: ReadonlySet<string>): Promise<MyBiddingGame[]> {
  if (playerIds.size === 0) return [];
  const tournament = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: { koArmageddonBidding: true, koArmageddonMaxSeconds: true },
  });
  if (!tournament?.koArmageddonBidding) return [];
  const mine = [...playerIds];
  const games = await db.pairing.findMany({
    where: {
      round: { tournamentId, koTiebreakStage: "ARMAGEDDON" },
      result: "NOT_PLAYED",
      blackPlayerId: { not: null },
      OR: [{ whitePlayerId: { in: mine } }, { blackPlayerId: { in: mine } }],
    },
    select: { ...GAME, whitePlayer: { select: { id: true, name: true } }, blackPlayer: { select: { id: true, name: true } } },
  });
  return games.map((g) => {
    const [me, opponent] = playerIds.has(g.whitePlayerId) ? [g.whitePlayer, g.blackPlayer!] : [g.blackPlayer!, g.whitePlayer];
    const { outcome } = biddingGame(g, tournament.koArmageddonMaxSeconds);
    return {
      pairingId: g.id,
      me,
      opponent: opponent.name,
      maxSeconds: tournament.koArmageddonMaxSeconds,
      myBid: g.armageddonBids.find((b) => b.playerId === me.id)?.seconds ?? null,
      opponentHasBid: g.armageddonBids.some((b) => b.playerId === opponent.id),
      outcome: outcome && { iHaveBlack: outcome.blackPlayerId === me.id, blackSeconds: outcome.blackSeconds, byLot: outcome.byLot },
    };
  });
}

/** Why a bid is refused (keys of `tournamentApi`). */
export const BID_REFUSALS = ["armageddonBidNotOpen", "armageddonBidClosed", "armageddonBidRange"] as const;
export type BidRefusal = (typeof BID_REFUSALS)[number];

/** The round of an Armageddon game of the tournament; null: no such game. */
export function biddingRound(tournamentId: string, pairingId: string) {
  return db.round.findFirst({
    where: { tournamentId, koTiebreakStage: "ARMAGEDDON", pairings: { some: { id: pairingId } } },
    select: { id: true, roundNumber: true },
  });
}

/**
 * Store a bid; the second one names Black and swaps the seats if needed. Under
 * the round lock, so two bids at once settle one after the other. A settled
 * bidding stays: `reopen` (the arbiter) lets both bid again.
 */
export async function placeBidTx(
  tx: Prisma.TransactionClient,
  args: { roundId: string; pairingId: string; playerId: string; seconds: number },
): Promise<{ ok: true; outcome: BidOutcome | null } | { ok: false; error: BidRefusal; maxSeconds?: number }> {
  const status = await lockRound(tx, args.roundId);
  const game = await tx.pairing.findFirst({
    where: { id: args.pairingId, roundId: args.roundId, round: { koTiebreakStage: "ARMAGEDDON" } },
    select: { ...GAME, onlineGame: { select: { id: true } }, round: { select: { tournament: { select: { koArmageddonBidding: true, koArmageddonMaxSeconds: true } } } } },
  });
  if (status === null || !game || !game.blackPlayerId || !game.round.tournament.koArmageddonBidding) return { ok: false, error: "armageddonBidNotOpen" };
  const players: [string, string] = [game.whitePlayerId, game.blackPlayerId];
  if (!players.includes(args.playerId)) return { ok: false, error: "armageddonBidNotOpen" };
  if (game.result !== "NOT_PLAYED" || game.onlineGame || game.armageddonBids.length >= 2) return { ok: false, error: "armageddonBidClosed" };
  const maxSeconds = game.round.tournament.koArmageddonMaxSeconds;
  if (!isBidAllowed(args.seconds, maxSeconds)) return { ok: false, error: "armageddonBidRange", maxSeconds };

  await tx.armageddonBid.upsert({
    where: { pairingId_playerId: { pairingId: game.id, playerId: args.playerId } },
    create: { pairingId: game.id, playerId: args.playerId, seconds: args.seconds },
    update: { seconds: args.seconds },
  });
  const bids = [...game.armageddonBids.filter((b) => b.playerId !== args.playerId), { playerId: args.playerId, seconds: args.seconds }];
  const outcome = bidOutcome(bids, players, () => randomInt(2) as 0 | 1);
  if (outcome && outcome.blackPlayerId !== game.blackPlayerId) {
    await tx.pairing.update({ where: { id: game.id }, data: { whitePlayerId: game.blackPlayerId, blackPlayerId: game.whitePlayerId } });
  }
  return { ok: true, outcome };
}

/** Both bid again (the arbiter): the bids of a game without a result are dropped. */
export async function clearBidsTx(tx: Prisma.TransactionClient, args: { roundId: string; pairingId: string }): Promise<BidRefusal | null> {
  const status = await lockRound(tx, args.roundId);
  const game = await tx.pairing.findFirst({ where: { id: args.pairingId, roundId: args.roundId }, select: { result: true } });
  if (status === null || !game) return "armageddonBidNotOpen";
  if (game.result !== "NOT_PLAYED") return "armageddonBidClosed";
  await tx.armageddonBid.deleteMany({ where: { pairingId: args.pairingId } });
  return null;
}
