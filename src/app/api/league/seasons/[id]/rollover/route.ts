import { NextResponse } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireEventAccess } from "@/lib/auth-helpers";
import { authed, exit, parseBody, route } from "@/lib/api/route";
import { uniqueViolationTarget } from "@/lib/db-errors";
import { planSeasonRollover } from "@/lib/league/rollover";
import { applySeasonRollover, RolloverStateChangedError } from "@/lib/league/rollover-apply";
import { loadRolloverInput } from "@/lib/league/rollover-load";
import { sendNextSeasonMails } from "@/lib/league/league-mail";
import { generateSlug } from "@/lib/slug";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { seasonRolloverSchema } from "@/lib/validations/league";

type Params = { id: string };

/**
 * The season rollover (docs/plans/team-leagues.md, Phase 2): `preview: true`
 * answers the plan (who goes up, down, stays; the refusals, as codes the
 * dialog translates under `leagueRollover.refusal`); otherwise a plan without
 * refusals is written — the next season with its divisions and teams, new
 * rows only (`applySeasonRollover`, which also writes the audit entries of
 * every source and new division in its transaction). A plan with refusals:
 * 409 with the plan. A unique violation is told apart by its column: the
 * season's web address (409 `slugAlreadyInUse`), a next season created
 * meanwhile (`previousSeasonId`: 409 `rolloverStateChanged`, e.g. a double
 * submit), a division's derived web address (409 `divisionSlugTaken`).
 * `carryOfficials` (absent = true): the team officials follow their team into
 * the next season (Phase 5 review m22) and are mailed that participation must
 * be confirmed again (league WTO port, phase 6); `carrySquads` (absent =
 * true): the clubs' squad lists follow as PENDING entries. The § 11 inputs
 * (`declinedReprieves`, `relegatedIn`, `placements`, `tieDecisions`) go to the
 * planner as they are.
 */
export const POST = route<Params>(
  "POST /api/league/seasons/[id]/rollover",
  { ns: "common" },
  async (request, { id }) => {
    const { session } = authed(await requireEventAccess(id));
    const body = await parseBody(request, seasonRolloverSchema, { ns: "common", key: "validationFailed" });
    const tL = await getTranslations("leagueApi");

    const loaded = await loadRolloverInput(id, {
      relegationTargets: body.relegationTargets,
      declinedPromotions: body.declinedPromotions,
      declinedReprieves: body.declinedReprieves,
      relegatedIn: body.relegatedIn,
      placements: body.placements,
      tieDecisions: body.tieDecisions,
    });
    if (!loaded) exit(NextResponse.json({ error: tL("seasonNotFound") }, { status: 404 }));
    const plan = planSeasonRollover(loaded.input);
    if (body.preview) return NextResponse.json({ season: loaded.season, plan });
    if (plan.refusals.length > 0) {
      return NextResponse.json({ error: tL("rolloverRefused"), season: loaded.season, plan }, { status: 409 });
    }

    const tA = await getTranslations("apiError");
    const slugTaken = () =>
      NextResponse.json({ error: tA("slugAlreadyInUse"), details: { field: "publicSlug" } }, { status: 409 });
    const publicSlug = body.publicSlug || generateSlug(body.name);
    if (await db.event.findUnique({ where: { publicSlug }, select: { id: true } })) return slugTaken();

    const applied = await db
      .$transaction(
        (tx) =>
          applySeasonRollover(tx, {
            sourceEventId: id,
            plan,
            next: { name: body.name, seasonLabel: body.seasonLabel || null, publicSlug },
            userId: session.user.id,
            carryOfficials: body.carryOfficials !== false,
            carrySquads: body.carrySquads !== false,
          }),
        TOURNAMENT_WRITE_TX,
      )
      .catch((err: unknown) => {
        const unique = uniqueViolationTarget(err);
        if (unique) {
          const on = (field: string) => unique.fields.some((f) => f.includes(field));
          if (on("previousSeasonId")) exit(NextResponse.json({ error: tL("rolloverStateChanged") }, { status: 409 }));
          if (unique.model === "Tournament") exit(NextResponse.json({ error: tL("divisionSlugTaken") }, { status: 409 }));
          exit(slugTaken());
        }
        if (err instanceof RolloverStateChangedError) {
          exit(NextResponse.json({ error: tL("rolloverStateChanged") }, { status: 409 }));
        }
        throw err;
      });
    // After the commit: the carried officials hear of the new season (participation to confirm).
    const mailed = applied.officialsCarried > 0 ? await sendNextSeasonMails({ eventId: applied.eventId, locale: await getLocale() }) : 0;
    return NextResponse.json({ ...applied, officialsMailed: mailed, plan }, { status: 201 });
  },
);
