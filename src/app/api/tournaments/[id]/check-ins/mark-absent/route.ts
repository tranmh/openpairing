import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, route } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/check-ins/mark-absent",
  { ns: "common" },
  async (_request, { id }) => {
    const { session } = authed(await requireTournamentAccess(id));

    // Once a round was played, "mark absent" would withdraw players who
    // already have results: the explained MARK_ABSENT_AFTER_ROUND block
    // (class ii, 409; docs/plans/arbiter-flexibility.md, Phase 4) — withdraw
    // single players in the participant list instead.
    const completedRound = await db.round.findFirst({
      where: { tournamentId: id, status: "COMPLETED" },
      select: { id: true },
    });
    if (completedRound) {
      blocked(
        {
          code: "MARK_ABSENT_AFTER_ROUND",
          error: { ns: "tournamentApi", key: "cannotMarkAbsentAfterRounds" },
        },
        id,
      );
    }

    // Find all active players without a check-in
    const playersWithoutCheckIn = await db.player.findMany({
      where: {
        tournamentId: id,
        active: true,
        checkIn: null,
      },
      select: { id: true },
    });

    if (playersWithoutCheckIn.length === 0) {
      return NextResponse.json({ markedInactive: 0 });
    }

    // Mark them as inactive
    const result = await db.player.updateMany({
      where: {
        id: { in: playersWithoutCheckIn.map((p) => p.id) },
      },
      data: { active: false },
    });

    await logAudit({
      tournamentId: id,
      actor: userActor(session),
      type: "CHECKIN_MARKED_ABSENT",
      entity: { type: "tournament", id },
      meta: { markedInactive: result.count, playerIds: playersWithoutCheckIn.map((p) => p.id) },
    });

    return NextResponse.json({ markedInactive: result.count });
  },
);
