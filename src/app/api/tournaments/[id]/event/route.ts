import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess, requireOwnerPermission, assertEventAttachable } from "@/lib/auth-helpers";
import { authed, blocked, pass, readJson, route } from "@/lib/api/route";
import { testCopyNotPublicBlock } from "@/lib/test-copy";
import { applyLeagueDefaultsTx } from "@/lib/league/league-defaults";

/**
 * Focused endpoint for attaching/detaching a tournament to/from an event.
 * Body: { eventId: string | null }. Only the tournament OWNER (or ADMIN) may
 * change membership, and the chosen event must be owned by the same user
 * (or by ADMIN). A team tournament attached to a league season without a
 * league setting of its own gets the SVW WTO defaults in the same
 * transaction (league WTO port, phase 1; src/lib/league/league-defaults.ts).
 */
type Params = { id: string };

export const PUT = route<Params>(
  "PUT /api/tournaments/[id]/event",
  { ns: "apiError" },
  async (request, { id }) => {
    const { permission, role, session } = authed(await requireTournamentAccess(id));

    pass(await requireOwnerPermission(permission));

    const body = (await readJson(request)) as { eventId?: string | null };
    const eventId = body.eventId ?? null;

    pass(await assertEventAttachable(role, session.user.id, eventId));

    // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) is never part
    // of an event: the event hub is public. Detaching stays allowed.
    if (eventId) {
      const current = await db.tournament.findUnique({
        where: { id },
        select: { isTestCopy: true },
      });
      if (current?.isTestCopy) blocked(testCopyNotPublicBlock(), id);
    }

    const tournament = await db.$transaction(async (tx) => {
      const updated = await tx.tournament.update({
        where: { id },
        data: { eventId },
      });
      if (eventId) await applyLeagueDefaultsTx(tx, id);
      return updated;
    });

    return NextResponse.json({ id: tournament.id, eventId: tournament.eventId });
  },
);
