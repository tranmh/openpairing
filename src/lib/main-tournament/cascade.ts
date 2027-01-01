/** What a change of the main tournament's settings means for its further stages: one name, one address, one visibility. */
import type { Prisma, Tournament } from "@/generated/prisma/client";
import { stageSlug } from "./address";

type Shared = Pick<Tournament, "id" | "name" | "publicSlug" | "visibility" | "eventId">;

/** In the transaction of the settings update, after it; `before`: the row as it was. */
export async function carryToStages(tx: Prisma.TransactionClient, before: Shared): Promise<void> {
  const after = await tx.tournament.findUniqueOrThrow({ where: { id: before.id }, select: { id: true, name: true, publicSlug: true, visibility: true, eventId: true } });
  const renamed = before.name !== after.name;
  const moved = before.publicSlug !== after.publicSlug;
  const shown = before.visibility !== after.visibility;
  const event = before.eventId !== after.eventId;
  if (!renamed && !moved && !shown && !event) return;
  const stages = await tx.tournamentFollowUp.findMany({ where: { mainId: after.id }, orderBy: { number: "asc" }, select: { number: true, target: { select: { id: true, name: true } } } });
  for (const { number, target } of stages) {
    const prefix = `${before.name} – `;
    await tx.tournament.update({
      where: { id: target.id },
      data: {
        ...(renamed && target.name.startsWith(prefix) ? { name: `${after.name} – ${target.name.slice(prefix.length)}` } : {}),
        ...(moved ? { publicSlug: after.publicSlug && stageSlug(after.publicSlug, number) } : {}),
        ...(shown ? { visibility: after.visibility } : {}),
        ...(event ? { eventId: after.eventId } : {}),
      },
    });
  }
}
