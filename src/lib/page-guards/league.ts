import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { sessionPredatesConfirmation } from "@/lib/auth-helpers";
import { db } from "@/lib/db";

/**
 * A page under /league/my: a session older than the account's address
 * confirmation holds no league grant. The area's layout shows the "sign in
 * again" note in the page's place.
 */
export async function requireCurrentLeagueSession(): Promise<void> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { addressConfirmedAt: true } });
  if (sessionPredatesConfirmation(session, user?.addressConfirmedAt)) notFound();
}
