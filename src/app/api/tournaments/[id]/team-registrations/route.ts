import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

/**
 * List team registrations (captain-submitted whole teams). Mirrors the
 * individual registrations list route: mutation guard because rows carry
 * contact data (captain email) — foreign read-only arbiters get 403.
 */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/team-registrations",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const url = new URL(request.url);
    const status = url.searchParams.get("status");

    const where: Record<string, unknown> = { tournamentId: id };
    if (status && ["PENDING", "APPROVED", "REJECTED"].includes(status)) {
      where.status = status;
    }

    const teamRegistrations = await db.teamRegistration.findMany({
      where,
      include: {
        team: { select: { id: true, name: true, startingRank: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(teamRegistrations);
  },
);
