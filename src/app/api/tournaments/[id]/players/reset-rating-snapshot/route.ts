import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, route } from "@/lib/api/route";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

/**
 * Reset the frozen Tournament-DWZ snapshot (`Player.ratingNationalAtStart` /
 * `ratingInternationalAtStart`) back to NULL for every player in the
 * tournament. Only allowed BEFORE any non-PENDING round has been generated —
 * once a real round exists, the snapshot is binding under FIDE C.04 / DSB
 * Turnierordnung and must not be changed.
 *
 * Recovery path for the failure mode where an earlier eager snapshot leaked
 * atStart=0 onto an unrated player. With the snapshot now committed in the
 * same tx as the round it stamps (see rounds/route.ts), this endpoint is
 * mainly relevant for tournaments that hit the old bug.
 */
export const POST = route<Params>(
  "POST /api/tournaments/[id]/players/reset-rating-snapshot",
  { ns: "common" },
  async (_request, { id }) => {
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    // Hard guard: the snapshot is binding once a real round exists.
    // PENDING rounds are placeholders from import / restore — they don't
    // count as "round generated".
    const nonPendingRounds = await db.round.count({
      where: { tournamentId: id, status: { not: "PENDING" } },
    });
    if (nonPendingRounds > 0) {
      return NextResponse.json(
        { error: tApi("cannotResetSnapshotAfterRounds") },
        { status: 409 },
      );
    }

    const result = await db.$transaction(async (tx) => {
      const affected = await tx.player.count({
        where: {
          tournamentId: id,
          OR: [
            { ratingNationalAtStart: { not: null } },
            { ratingInternationalAtStart: { not: null } },
          ],
        },
      });

      const updated = await tx.player.updateMany({
        where: { tournamentId: id },
        data: {
          ratingNationalAtStart: null,
          ratingInternationalAtStart: null,
        },
      });

      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "RATING_SNAPSHOT_RESET",
          entity: { type: "tournament", id },
          meta: { affectedPlayers: affected, totalPlayers: updated.count },
        },
        tx,
      );

      return updated;
    }, ROUND_WRITE_TX);

    return NextResponse.json({ count: result.count });
  },
);
