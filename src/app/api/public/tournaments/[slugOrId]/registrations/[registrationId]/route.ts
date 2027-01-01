import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { addressMayTry } from "@/lib/address-limit";
import { parseBody, route } from "@/lib/api/route";
import { db } from "@/lib/db";
import { notifyNewRegistration } from "@/lib/notify/new-registration";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { registrationContact } from "@/lib/registration/contact";
import { DuplicateRegistrationError } from "@/lib/registration/duplicates";
import { checkRequirements } from "@/lib/registration/fide-check";
import { ENTRANT_FIELDS, mayManage, updateRegistration, withdrawRegistration, type EntrantValues, type ManageOutcome } from "@/lib/registration/manage";
import { hasOverlongText, requirementRefusal } from "@/lib/registration/refusal";
import { requiredFields } from "@/lib/registration/requirements";
import { withSchoolGrade } from "@/lib/registration/school-grade";
import { fillFreedPlaces } from "@/lib/registration/waitlist";
import { registrationManageSchema } from "@/lib/validations/registration";

type Params = { slugOrId: string; registrationId: string };

/**
 * Whoever registered a player changes the entry or withdraws it, until the
 * deadline or the start: the account that made it, or the personal link's
 * token (docs/plans/self-registration-v2.md).
 */
export const PATCH = route<Params>(
  "PATCH /api/public/tournaments/[slugOrId]/registrations/[registrationId]",
  { ns: "common", validation: { ns: "apiError", key: "invalidRegistrationData", details: false } },
  async (request, { slugOrId, registrationId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) return NextResponse.json({ error: t("tournamentNotFound") }, { status: 404 });
    if (!(await addressMayTry(request, "registration"))) {
      return NextResponse.json({ error: t("tooManyRequests") }, { status: 429 });
    }
    const body = await parseBody(request, registrationManageSchema, { ns: "apiError", key: "invalidRegistrationData", details: false });

    const registration = await db.registration.findFirst({ where: { id: registrationId, tournamentId: tournament.id } });
    // The same answer for a foreign registration as for none.
    if (!registration || !(await mayManage(registration, await registrationContact(tournament.id), body.token))) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }
    // Run on site with the offline app: the laptop may have approved the entry already.
    if (isRunOnSite(tournament)) {
      return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
    }

    let outcome: ManageOutcome;
    let name = String((registration.playerData as { name?: unknown }).name ?? "");
    let club: string | undefined;
    let fideCheck: string | null = null;
    if (body.action === "withdraw") {
      outcome = await withdrawRegistration(registration);
    } else {
      if (hasOverlongText(body.player)) return NextResponse.json({ error: t("invalidRegistrationData") }, { status: 400 });
      const player = withSchoolGrade(body.player, tournament.isSchoolTournament);
      const required = await checkRequirements([player], requiredFields(tournament.registrationRequiredFields));
      if (!required.ok) return requirementRefusal(required.refusal);
      [name, club, fideCheck] = [player.name, player.club, required.fide[0]];
      const values = Object.fromEntries(ENTRANT_FIELDS.map((k) => [k, player[k]])) as EntrantValues;
      try {
        outcome = await updateRegistration(registration, values, required.fide[0]);
      } catch (err) {
        if (!(err instanceof DuplicateRegistrationError)) throw err;
        return NextResponse.json({ error: t("duplicateRegistration", { name: err.playerName }) }, { status: 409 });
      }
    }
    if (outcome.kind === "over") return NextResponse.json({ error: t("registrationChangeOver") }, { status: 409 });
    if (outcome.kind === "decided") return NextResponse.json({ error: t("registrationChangeDecided") }, { status: 409 });

    if (body.action === "withdraw" && registration.status !== "WAITLISTED") await fillFreedPlaces(tournament.id);
    void notifyNewRegistration({ tournamentId: tournament.id, change: body.action, players: [{ name, club, fideCheck }], at: new Date() });
    return NextResponse.json({ status: body.action === "withdraw" ? "WITHDRAWN" : registration.status });
  },
);
