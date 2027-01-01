import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireTournamentAccess, requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { publishHall } from "@/lib/hall/hub";
import { hallLayoutSchema } from "@/lib/hall/plan";
import { loadHallView, neededBoards } from "@/lib/hall/public-hall";

export const dynamic = "force-dynamic";

/** The hall plan, the tables of the current round and the boards that need a table. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/hall", { ns: "common" }, async (_request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  const view = await loadHallView(id, false);
  return NextResponse.json({ ...view, needed: await neededBoards(id, view) }, { headers: { "Cache-Control": "no-store" } });
});

export const PUT = route<{ id: string }>("PUT /api/tournaments/[id]/hall", { ns: "common" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  const layout = (await parseBody(request, hallLayoutSchema, { ns: "apiError", key: "invalidData" })) as Prisma.InputJsonValue;
  await db.hallPlan.upsert({ where: { tournamentId: id }, create: { tournamentId: id, layout }, update: { layout } });
  publishHall(id);
  return NextResponse.json({ ok: true });
});
