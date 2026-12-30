import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, exit, parseBody, pass, route } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { isPlayableSplit, startsSplit } from "@/lib/knockout/split-start";
import { lockTournamentPlayers, lockTournamentRow } from "@/lib/rounds/lock";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { bracketStartsSchema } from "@/lib/validations/knockout-games";

type Params = { id: string };

/**
 * PUT — who starts in the upper and who in the lower bracket of a double
 * elimination with a split start (docs/plans/double-elimination.md). Fixed
 * once round 1 is paired. `upper: null` = by the seeding again.
 */
export const PUT = route<Params>("PUT /api/tournaments/[id]/bracket-starts", { ns: "common" }, async (request, { id }) => {
  const { permission, session } = authed(await requireTournamentAccess(id));
  pass(await requireConfigPermission(permission));
  const { upper } = await parseBody(request, bracketStartsSchema, { ns: "common", key: "validationFailed" });
  const t = await getTranslations("tournamentApi");
  const refuse = (error: string) => exit(NextResponse.json({ error }, { status: 409 }));

  await db.$transaction(async (tx) => {
    await lockTournamentPlayers(tx, id);
    await lockTournamentRow(tx, id);
    const tournament = await tx.tournament.findUniqueOrThrow({ where: { id }, select: { koBracketFormat: true, koAllStartUpper: true } });
    const paired = await tx.round.count({ where: { tournamentId: id, status: { not: "PENDING" } } });
    if (!startsSplit(tournament) || paired > 0) refuse(t("bracketStartsLocked"));

    const players = await tx.player.findMany({ where: { tournamentId: id, active: true }, select: { id: true, name: true, koBracket: true } });
    const chosen = new Set(upper ?? []);
    const above = players.filter((p) => chosen.has(p.id));
    const below = players.filter((p) => !chosen.has(p.id));
    if (upper !== null && !isPlayableSplit({ upper: above, lower: below })) refuse(t("koSplitNeedsTwoPerBracket"));

    await tx.player.updateMany({ where: { tournamentId: id }, data: { koBracket: null } });
    if (upper !== null) {
      await tx.player.updateMany({ where: { tournamentId: id, id: { in: above.map((p) => p.id) } }, data: { koBracket: "WINNER" } });
      await tx.player.updateMany({ where: { tournamentId: id, id: { in: below.map((p) => p.id) } }, data: { koBracket: "LOSER" } });
    }
    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "TOURNAMENT_SETTINGS_UPDATED",
        entity: { type: "tournament", id },
        before: { startUpperBracket: players.filter((p) => p.koBracket === "WINNER").map((p) => p.name) },
        after: { startUpperBracket: upper === null ? null : above.map((p) => p.name) },
      },
      tx,
    );
  }, TOURNAMENT_WRITE_TX);
  return NextResponse.json({ ok: true });
});
