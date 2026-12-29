import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { createReportLayoutSchema } from "@/lib/validations/report-layout";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/report-layouts",
  { ns: "common" },
  async (request, { id }) => {
    authed(await requireTournamentReadAccess(id));

    const url = new URL(request.url);
    const reportType = url.searchParams.get("reportType");

    const where: Record<string, unknown> = { tournamentId: id };
    if (reportType) where.reportType = reportType;

    const layouts = await db.reportLayout.findMany({
      where,
      orderBy: [{ reportType: "asc" }, { name: "asc" }],
    });

    return NextResponse.json(layouts);
  },
);

export const POST = route<Params>(
  "POST /api/tournaments/[id]/report-layouts",
  { ns: "common" },
  async (request, { id }) => {
    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const data = await parseBody(request, createReportLayoutSchema, {
      ns: "common",
      key: "validationFailed",
    });

    if (data.isDefault) {
      await db.reportLayout.updateMany({
        where: { tournamentId: id, reportType: data.reportType, isDefault: true },
        data: { isDefault: false },
      });
    }

    const layout = await db.reportLayout.create({
      data: {
        ...data,
        tournamentId: id,
      },
    });

    return NextResponse.json(layout, { status: 201 });
  },
);
