import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { promoteByStaff, reorderWaitlist, waitlistActionSchema } from "@/lib/registration/waitlist";

const REFUSAL = { full: "waitlistNoPlace", gone: "waitlistChanged", over: "tournamentFinishedNoRegistration" } as const;

/** The arbiter's side of the waiting list: let one in, or change the order. */
export const POST = route<{ id: string }>("POST /api/tournaments/[id]/waitlist", { ns: "common", validation: { ns: "apiError", key: "invalidData" } }, async (request, { id }) => {
  const { session } = authed(await requireTournamentAccess(id));
  const body = await parseBody(request, waitlistActionSchema, { ns: "apiError", key: "invalidData" });
  const t = await getTranslations("apiError");
  const actor = session.user.name ?? "";
  if (body.action === "order") {
    return (await reorderWaitlist(id, body.ids, actor)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: t("waitlistChanged") }, { status: 409 });
  }
  const outcome = await promoteByStaff(id, body.registrationId, actor);
  return outcome === "ok" ? NextResponse.json({ ok: true }) : NextResponse.json({ error: t(REFUSAL[outcome]) }, { status: 409 });
});
