/**
 * Double elimination: a corrected result whose match already led to played
 * ones (docs/plans/double-elimination.md). Both brackets are recalculated,
 * once the arbiter has accepted what is lost (KO_RESULT_RECALCULATE names the
 * matches): winner and loser of the corrected match change places in the
 * rounds after it, up to the first one where one of them has played. The
 * results of those matches go, the other matches of that round stay. The
 * rounds after it were paired from results that no longer exist: they are
 * deleted and paired again. A match left without a winner takes every round
 * after it along.
 *
 * Runs inside the result write's transaction, under the locks of the round
 * and of every later one. No audit, no translation (src/lib/CLAUDE.md).
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { lockRounds, lockTournamentRow } from "@/lib/rounds/lock";

type Tx = Prisma.TransactionClient;

/** What an accepted recalculation did, for the audit entry. */
export interface KoRecalculated {
  clearedGames: string[];
  deletedRounds: number[];
}

/** The caller's side: whether the arbiter accepted; `done` is filled in when it ran. */
export interface RecalculateRequest {
  accepted: boolean;
  done?: KoRecalculated;
}

export interface BracketPlace {
  roundNumber: number;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
}

/**
 * The step of the bracket a round belongs to: upper and lower rounds paired
 * together are one, a tiebreak belongs to its match's round.
 */
export function bracketStep(round: BracketPlace, rounds: readonly BracketPlace[], splitStart: boolean): number {
  let head = round;
  for (let i = 0; i < rounds.length && head.koTiebreakStage && head.koParentRoundNumber !== null; i++) {
    const parent = rounds.find((r) => r.roundNumber === head.koParentRoundNumber);
    if (!parent) break;
    head = parent;
  }
  const index = head.koRoundIndex ?? 0;
  switch (head.koBracketType ?? "WINNER") {
    case "WINNER":
      return index;
    case "LOSER":
      return splitStart ? index : index + 1;
    case "GRAND_FINAL":
      return Number.MAX_SAFE_INTEGER - 1;
    default:
      return Number.MAX_SAFE_INTEGER;
  }
}

/**
 * The block while the arbiter has not accepted, null when the brackets were
 * recalculated; `"impossible"` leaves the answer to KO_RESULT_LATER_ROUND: a
 * game with an online or broadcast game is never dropped here, and a round
 * paired meanwhile was not judged.
 */
export async function recalculateBrackets(
  tx: Tx,
  input: {
    tournamentId: string;
    stageId: string | null;
    splitStart: boolean;
    round: BracketPlace;
    laterRoundIds: readonly string[];
    latestRoundNumber: number;
    /** The matches with another winner; `winner` null: none any more. */
    flipped: readonly { a: string; b: string; winner: string | null }[];
  },
  request: RecalculateRequest,
): Promise<BlockInstance | null | "impossible"> {
  await lockRounds(tx, [...input.laterRoundIds]);
  const rounds = await tx.round.findMany({
    where: { tournamentId: input.tournamentId, ...(input.stageId ? { stageId: input.stageId } : {}) },
    orderBy: { roundNumber: "asc" },
    include: {
      pairings: {
        orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }],
        include: {
          whitePlayer: { select: { name: true } },
          blackPlayer: { select: { name: true } },
          onlineGame: { select: { id: true } },
          broadcastGame: { select: { id: true } },
        },
      },
    },
  });
  const stepOf = (r: BracketPlace) => bracketStep(r, rounds, input.splitStart);
  const own = stepOf(input.round);
  const later = rounds.filter((r) => stepOf(r) > own);
  const other = new Map(input.flipped.flatMap((m) => [[m.a, m.b], [m.b, m.a]] as const));
  const isTheirs = (g: { whitePlayerId: string; blackPlayerId: string | null }) => other.has(g.whitePlayerId) || (g.blackPlayerId !== null && other.has(g.blackPlayerId));
  const isPlayed = (g: { blackPlayerId: string | null; result: string }) => g.blackPlayerId !== null && g.result !== "NOT_PLAYED";

  const undecided = input.flipped.some((m) => m.winner === null);
  const stop = undecided ? own : Math.min(...later.filter((r) => r.pairings.some((g) => isTheirs(g) && isPlayed(g))).map(stepOf));
  if (!Number.isFinite(stop)) return "impossible";

  const kept = later.filter((r) => stepOf(r) <= stop);
  const deleted = later.filter((r) => stepOf(r) > stop);
  // The matches of the two players in the last round kept, tiebreaks included.
  const clearedGames = kept.filter((r) => stepOf(r) === stop).flatMap((r) => r.pairings.filter((g) => isTheirs(g) && g.blackPlayerId !== null).map((g) => ({ ...g, round: r })));
  const lost = [...clearedGames, ...deleted.flatMap((r) => r.pairings)];
  if (lost.some((g) => g.onlineGame || g.broadcastGame)) return "impossible";

  if (!request.accepted) {
    const names = [...new Set(lost.filter(isPlayed).map((g) => [g.whitePlayer.name, g.blackPlayer?.name ?? ""].sort().join(" – ")))];
    const params = { roundNumber: input.round.roundNumber, matches: names.join(", ") };
    return { code: "KO_RESULT_RECALCULATE", error: { ns: "blocks", key: "reason.KO_RESULT_RECALCULATE", params }, params };
  }

  const clearedIds = new Set(clearedGames.map((g) => g.id));
  for (const r of kept) {
    for (const g of r.pairings) {
      if (!isTheirs(g)) continue;
      // Its tiebreak games are played again only if the match is level again.
      if (r.koTiebreakStage && clearedIds.has(g.id)) {
        await tx.pairing.delete({ where: { id: g.id } });
        continue;
      }
      await tx.pairing.update({
        where: { id: g.id },
        data: {
          whitePlayerId: other.get(g.whitePlayerId) ?? g.whitePlayerId,
          blackPlayerId: g.blackPlayerId && (other.get(g.blackPlayerId) ?? g.blackPlayerId),
          ...(clearedIds.has(g.id) ? { result: "NOT_PLAYED" } : {}),
        },
      });
    }
  }
  await tx.resultSubmission.deleteMany({ where: { pairingId: { in: [...clearedIds] } } });

  const emptied = kept.filter((r) => r.koTiebreakStage && r.pairings.length > 0 && r.pairings.every((g) => clearedIds.has(g.id)));
  for (const r of kept) {
    const cleared = r.pairings.filter((g) => clearedIds.has(g.id));
    if (cleared.length === 0 || r.koTiebreakStage) continue;
    const slots = new Set(cleared.map((g) => g.koBracketSlot));
    const picks = Array.isArray(r.koManualResolutions) ? (r.koManualResolutions as { slotNumber?: number }[]) : null;
    await tx.round.update({
      where: { id: r.id },
      data: {
        status: r.pairings.some((g) => isPlayed(g) && !clearedIds.has(g.id)) ? "IN_PROGRESS" : "PAIRED",
        ...(picks ? { koManualResolutions: picks.filter((p) => !slots.has(p.slotNumber ?? null)) as Prisma.InputJsonValue } : {}),
      },
    });
  }

  const gone = [...emptied, ...deleted];
  if (gone.length > 0) {
    await lockTournamentRow(tx, input.tournamentId);
    const newest = await tx.round.findFirst({ where: { tournamentId: input.tournamentId }, orderBy: { roundNumber: "desc" }, select: { roundNumber: true } });
    if (newest && newest.roundNumber > input.latestRoundNumber) return "impossible";
    await tx.round.deleteMany({ where: { id: { in: gone.map((r) => r.id) } } });
  }
  request.done = { clearedGames: lost.filter(isPlayed).map((g) => g.id), deletedRounds: gone.map((r) => r.roundNumber) };
  return null;
}
