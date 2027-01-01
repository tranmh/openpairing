import type { Prisma } from "@/generated/prisma/client";
import { isSameRegistrationIdentity, type RegistrationIdentity } from "@/lib/profile/key";
import { canonicalName } from "./person-name";

/** Somebody already in the field, whatever the order and the umlauts of the name. */
export const isSameEntrant = (a: RegistrationIdentity, b: RegistrationIdentity) =>
  isSameRegistrationIdentity(a, b) || isSameRegistrationIdentity({ ...a, name: canonicalName(a.name) }, { ...b, name: canonicalName(b.name) });

/**
 * Everybody a new registration may not repeat: open registrations and players
 * of the tournament, withdrawn ones too (taking one back in is the arbiter's
 * job). Read under the Tournament row, so two submits take turns.
 */
export async function loadEntrantIdentities(
  tx: Pick<Prisma.TransactionClient, "registration" | "player">,
  tournamentId: string,
  except: { registrationId: string; playerId: string | null } | null = null,
): Promise<RegistrationIdentity[]> {
  const [open, players] = await Promise.all([
    tx.registration.findMany({ where: { tournamentId, status: { in: ["PENDING", "WAITLISTED"] }, ...(except ? { id: { not: except.registrationId } } : {}) }, select: { playerData: true } }),
    tx.player.findMany({
      where: { tournamentId, ...(except?.playerId ? { id: { not: except.playerId } } : {}) },
      select: { name: true, fideId: true, nationalId: true, pkz: true, dwzIndex: true, birthDate: true },
    }),
  ]);
  return [
    ...open.map((r) => r.playerData as Partial<RegistrationIdentity> | null).filter((d): d is RegistrationIdentity => !!d && typeof d.name === "string"),
    ...players,
  ];
}

/** Raised inside the transaction: this player is in the tournament already. */
export class DuplicateRegistrationError extends Error {
  constructor(readonly playerName: string) {
    super("duplicateRegistration");
    this.name = "DuplicateRegistrationError";
  }
}
