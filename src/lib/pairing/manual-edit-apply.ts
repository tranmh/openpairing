/**
 * The pairing rows written by the individual pairing editor's save
 * (PATCH /api/tournaments/[id]/rounds/[roundNumber]/pairings), inside the
 * route's transaction after the round lock and the re-checks under it. No
 * audit, no backup (src/lib/CLAUDE.md, "Route logic split").
 */
import type { Prisma } from "@/generated/prisma/client";
import type { KoSlotAssignment } from "@/lib/knockout/manual-slots";
import { deleteOnlineMirror } from "@/lib/online/mirror";
import {
  additionKey,
  additionResult,
  becomesByeResult,
  resetsByeResult,
  type EditMutation,
  type EditorByeResult,
} from "@/lib/pairing/manual-edit";

type Tx = Prisma.TransactionClient;

/**
 * Deletions, then updates (marked manual; a bye row that gets a black player
 * drops its bye result, a game left without its black player becomes a bye),
 * then additions, then — knockout — the untouched rows whose slot moved.
 * `lockedPairings` are the round's rows as read under the round lock;
 * `koSlots` the slots every row has after the edit (null outside a knockout
 * bracket round). `byeResult` is the tournament's pairing bye
 * (`getByeResult(tournament.pointsForBye)`), the result a player left alone
 * gets — the same the round generators write.
 */
export async function applyPairingEdit(
  tx: Tx,
  {
    roundId,
    mutation: { updates, deletions, additions },
    lockedPairings,
    koSlots,
    byeResult = "BYE",
  }: {
    roundId: string;
    /** Deletions as Prisma's `in` takes them (a mutable list). */
    mutation: Omit<EditMutation, "deletions"> & { deletions: string[] };
    lockedPairings: readonly {
      id: string;
      result: string;
      koBracketSlot: number | null;
      koMatchNumber: number | null;
    }[];
    koSlots: ReadonlyMap<string, KoSlotAssignment> | null;
    /** The tournament's pairing bye; a full-point BYE when not given. */
    byeResult?: EditorByeResult;
  },
): Promise<void> {
  // Delete
  if (deletions.length > 0) {
    await tx.pairing.deleteMany({
      where: { id: { in: deletions } },
    });
    // Their online games cascaded away; their mirror rows go with them.
    await deleteOnlineMirror(tx, [roundId]);
  }

  // Update
  const resultById = new Map(lockedPairings.map((p) => [p.id, p.result]));
  for (const upd of updates) {
    // Seating a black player on a bye row turns it into a game (resetsByeResult).
    const prevResult = resultById.get(upd.pairingId) ?? "NOT_PLAYED";
    const resetByeResult = resetsByeResult(prevResult, upd.blackPlayerId);
    await tx.pairing.update({
      where: { id: upd.pairingId },
      data: {
        whitePlayerId: upd.whitePlayerId,
        blackPlayerId: upd.blackPlayerId,
        boardNumber: upd.boardNumber,
        isManual: true,
        ...(resetByeResult ? { result: "NOT_PLAYED" as const } : {}),
        // A game whose black player was taken off becomes a bye (becomesByeResult).
        ...(becomesByeResult(prevResult, upd.blackPlayerId) ? { result: additionResult(null, byeResult) } : {}),
        ...(koSlots?.get(upd.pairingId) ?? {}),
      },
    });
  }

  // Add
  for (const [index, add] of additions.entries()) {
    await tx.pairing.create({
      data: {
        whitePlayerId: add.whitePlayerId,
        blackPlayerId: add.blackPlayerId,
        boardNumber: add.boardNumber,
        result: additionResult(add.blackPlayerId, byeResult),
        isManual: true,
        roundId,
        ...(koSlots?.get(additionKey(index)) ?? {}),
      },
    });
  }

  // Knockout: rows the edit did not touch whose slot moved (a round made
  // by hand renumbers from the board order).
  if (koSlots) {
    const touched = new Set([...deletions, ...updates.map((u) => u.pairingId)]);
    for (const row of lockedPairings) {
      if (touched.has(row.id)) continue;
      const slot = koSlots.get(row.id);
      if (slot && (slot.koBracketSlot !== row.koBracketSlot || slot.koMatchNumber !== row.koMatchNumber)) {
        await tx.pairing.update({ where: { id: row.id }, data: slot });
      }
    }
  }
}
