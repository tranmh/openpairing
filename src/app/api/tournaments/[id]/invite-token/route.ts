import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { requireTournamentAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { authed, pass, route } from "@/lib/api/route";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/invite-token",
  { ns: "common" },
  async (_request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const registrationToken = randomUUID();
    const tournament = await db.tournament.update({
      where: { id },
      data: { registrationToken },
      select: { registrationToken: true },
    });

    return NextResponse.json(tournament);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/invite-token",
  { ns: "common" },
  async (_request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    await db.tournament.update({
      where: { id },
      data: { registrationToken: null },
    });

    return NextResponse.json({ success: true });
  },
);
