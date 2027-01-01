import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/registrations",
  { ns: "apiError" },
  async (request, { id }) => {
    authed(await requireTournamentAccess(id));

    const url = new URL(request.url);
    const status = url.searchParams.get("status");

    const where: Record<string, unknown> = { tournamentId: id };
    if (status && ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "WAITLISTED"].includes(status)) {
      where.status = status;
    }

    const registrations = await db.registration.findMany({
      where,
      omit: { manageTokenHash: true, promotionTokenHash: true },
      include: {
        player: { select: { id: true, name: true, startingRank: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(registrations);
  },
);
