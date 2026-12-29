import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireEventAccess } from "@/lib/auth-helpers";
import { authed, parseBody, route } from "@/lib/api/route";
import { dayToDate } from "@/lib/league/squad-apply";
import { requireSquadSeason, squadSettingsJson } from "@/lib/league/squad-route";
import { loadSeasonSquadSettings } from "@/lib/league/squad-store";
import { squadSettingsSchema } from "@/lib/validations/lineup";

type Params = { id: string };

/** A league season's squad settings (docs/plans/team-leagues.md, Phase 4). */
export const GET = route<Params>("GET /api/league/seasons/[id]/squad-settings", { ns: "common" }, async (_request, { id }) => {
  authed(await requireEventAccess(id));
  return NextResponse.json(squadSettingsJson(await requireSquadSeason(id)));
});

/**
 * Change the season's squad settings (only the fields sent): the squad
 * deadline and the participation deadline. The guest quota, the lock-in
 * threshold and the lists per player are division rules since the WTO port
 * (`leagueLineupRules` / `leagueSquadRules`, the division settings). Refused
 * while the season is checked out as a whole (`eventLock`).
 */
export const PUT = route<Params>("PUT /api/league/seasons/[id]/squad-settings", { ns: "common" }, async (request, { id }) => {
  authed(await requireEventAccess(id, { eventLock: true }));
  await requireSquadSeason(id);
  const body = await parseBody(request, squadSettingsSchema, { ns: "common", key: "validationFailed" });
  await db.event.update({
    where: { id },
    data: {
      ...(body.squadDeadline !== undefined ? { squadDeadline: dayToDate(body.squadDeadline) } : {}),
      ...(body.participationDeadline !== undefined ? { participationDeadline: dayToDate(body.participationDeadline) } : {}),
    },
  });
  return NextResponse.json(squadSettingsJson((await loadSeasonSquadSettings(db, id))!));
});
