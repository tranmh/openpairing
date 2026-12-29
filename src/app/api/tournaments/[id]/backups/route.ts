import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { buildBackupJson } from "@/lib/backup";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/backups",
  { ns: "apiError" },
  async (_request, { id }) => {
    authed(await requireTournamentAccess(id));

    const backups = await db.tournamentBackup.findMany({
      where: { tournamentId: id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        trigger: true,
        roundNumber: true,
        createdAt: true,
      },
    });

    return NextResponse.json(backups);
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/backups",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireTournamentAccess(id));

    const data = await buildBackupJson(id);
    if (!data) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    const backup = await db.tournamentBackup.create({
      data: {
        tournamentId: id,
        trigger: "MANUAL",
        data: data as object,
      },
      select: {
        id: true,
        trigger: true,
        roundNumber: true,
        createdAt: true,
      },
    });

    return NextResponse.json(backup, { status: 201 });
  },
);
