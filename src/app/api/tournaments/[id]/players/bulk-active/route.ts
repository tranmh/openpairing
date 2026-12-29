import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { authed, route, validate } from "@/lib/api/route";
import { logAudit, userActor } from "@/lib/audit";
import { loadActiveElsewhere } from "@/lib/event/active-elsewhere";
import { noticePayload } from "@/lib/api/late-entry";
import { loadReinstatedNoticeForMany } from "@/lib/late-entry/reinstated";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { bulkActiveSchema } from "@/lib/validations/player";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/players/bulk-active",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));

    const body = await request.json().catch(() => null);
    const { active } = validate(bulkActiveSchema, body, { ns: "common", key: "validationFailed" });

    const result = await db.$transaction(async (tx) => {
      const beforeCount = await tx.player.count({
        where: { tournamentId: id, active: !active },
      });
      // Reinstating: a row a move withdrew while the person is active in
      // another tournament of the event stays withdrawn — reinstating it
      // would enter them twice (docs/plans/arbiter-flexibility.md, Phase 4).
      // It is reported; the single reinstate explains it and asks. Only the
      // withdrawn rows judged here are reinstated: one a move withdraws
      // meanwhile is not brought back unseen.
      let skipped: { id: string; name: string; tournamentId: string; tournamentName: string }[] = [];
      let reinstated: { id: string; name: string }[] = [];
      let where: { tournamentId: string; OR?: ({ active: true } | { id: { in: string[] } })[] } = { tournamentId: id };
      if (active) {
        const withdrawnRows = await tx.player.findMany({
          where: { tournamentId: id, active: false },
          select: { id: true, name: true },
        });
        const withdrawn = withdrawnRows.map((p) => p.id);
        const elsewhere = await loadActiveElsewhere(tx, id, { playerIds: withdrawn });
        reinstated = withdrawnRows.filter((p) => !elsewhere.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
        skipped = [...elsewhere.values()].map((e) => ({
          id: e.playerId,
          name: e.name,
          tournamentId: e.tournamentId,
          tournamentName: e.tournamentName,
        }));
        where = { tournamentId: id, OR: [{ active: true }, { id: { in: withdrawn.filter((w) => !elsewhere.has(w)) } }] };
      }
      const updated = await tx.player.updateMany({
        where,
        // Reinstating also clears a portal withdrawal (see the single PATCH).
        data: active ? { active, withdrawnAt: null, withdrawnReason: null } : { active },
      });
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: "PLAYER_BULK_ACTIVE_TOGGLED",
          entity: { type: "tournament", id },
          meta: {
            active,
            affectedCount: beforeCount - skipped.length,
            totalCount: updated.count,
            ...(skipped.length > 0 ? { skippedActiveElsewhere: skipped.map((s) => s.id) } : {}),
          },
        },
        tx,
      );
      // As the single reinstatement (players/[playerId] PATCH): the
      // Tournament row last, after the Player rows, so a round generation
      // holding it is waited for and the notice below sees its round; one
      // that comes second refuses on the reinstated players (FINDING-13).
      if (active && reinstated.length > 0) await lockTournamentRow(tx, id);
      return { count: updated.count, skipped, reinstated };
    }, ROUND_WRITE_TX);

    if (!active) return NextResponse.json({ count: result.count });
    // Reinstated while a Swiss round is paired without them: the answer names
    // them in one notice (REINSTATED_OPEN_ROUND_SEVERAL), as the single PATCH
    // answers REINSTATED_OPEN_ROUND (F-A3).
    const { notice, notInRound } = await loadReinstatedNoticeForMany(id, result.reinstated);
    return NextResponse.json({
      count: result.count,
      skipped: result.skipped,
      notice: await noticePayload(notice, id),
      reinstatedNotInRound: notInRound,
    });
  },
);
