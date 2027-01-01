import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { getPortalEmail } from "@/lib/portal-auth";

/**
 * Whose address a registration carries: the signed-in account's, else the one
 * proven by the portal's sign-in link. Null: the form asks for an address,
 * which is then unproven (`_addressUnverified`): it links no account and
 * claims no profile.
 */
export type RegistrationContact = { kind: "account"; email: string; userId: string; name: string } | { kind: "portal"; email: string };

export async function registrationContact(tournamentId: string): Promise<RegistrationContact | null> {
  const id = (await auth())?.user?.id;
  const user = id ? await db.user.findUnique({ where: { id }, select: { id: true, email: true, name: true } }) : null;
  if (user) return { kind: "account", email: user.email, userId: user.id, name: user.name };
  const email = await getPortalEmail(tournamentId);
  return email ? { kind: "portal", email } : null;
}
