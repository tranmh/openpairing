import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { registrationContact } from "@/lib/registration/contact";
import { loadOwnRegistrations, type RegistrationVisitor } from "@/lib/registration/manage";
import { loadPrefill } from "@/lib/registration/prefill";

/**
 * Who the registration form speaks to: the visitor's own address, own entries
 * and own details. Apart from the page, which browsers and the service worker
 * may keep (docs/plans/self-registration-v2.md).
 */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/registrations/mine", { ns: "common" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) {
    const t = await getTranslations("apiError");
    return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
  }
  const contact = await registrationContact(tournament.id);
  const body: RegistrationVisitor = {
    contact: contact ? { kind: contact.kind, email: contact.email } : null,
    own: await loadOwnRegistrations(tournament.id, contact),
    prefill: contact?.kind === "account" ? await loadPrefill(contact.userId, contact.name) : null,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
});
