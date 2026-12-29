import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { updateReportLayoutSchema } from "@/lib/validations/report-layout";
import { requireTournamentAccess, requireTournamentReadAccess, requireConfigPermission } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import { authed, parseBody, pass, route } from "@/lib/api/route";

type Params = { id: string; layoutId: string };

export const GET = route<Params>(
  "GET /api/tournaments/[id]/report-layouts/[layoutId]",
  { ns: "common" },
  async (_request, { id, layoutId }) => {
    const tc = await getTranslations("common");

    authed(await requireTournamentReadAccess(id));

    const layout = await db.reportLayout.findFirst({
      where: { id: layoutId, tournamentId: id },
    });

    if (!layout) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }
    return NextResponse.json(layout);
  },
);

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/report-layouts/[layoutId]",
  { ns: "common" },
  async (request, { id, layoutId }) => {
    const tc = await getTranslations("common");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const existing = await db.reportLayout.findFirst({
      where: { id: layoutId, tournamentId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    const data = await parseBody(request, updateReportLayoutSchema, {
      ns: "common",
      key: "validationFailed",
    });

    if (data.isDefault) {
      await db.reportLayout.updateMany({
        where: {
          tournamentId: id,
          reportType: existing.reportType,
          isDefault: true,
          id: { not: layoutId },
        },
        data: { isDefault: false },
      });
    }

    const updated = await db.reportLayout.update({
      where: { id: layoutId },
      data,
    });

    await logAudit({
      tournamentId: id,
      actor: userActor(authResult.session),
      type: "REPORT_LAYOUT_UPDATED",
      entity: { type: "reportLayout", id: layoutId },
      before: { name: existing.name, isDefault: existing.isDefault, reportType: existing.reportType },
      after: { name: updated.name, isDefault: updated.isDefault, reportType: updated.reportType },
    });

    return NextResponse.json(updated);
  },
);

export const DELETE = route<Params>(
  "DELETE /api/tournaments/[id]/report-layouts/[layoutId]",
  { ns: "common" },
  async (_request, { id, layoutId }) => {
    const tc = await getTranslations("common");

    const authResult = authed(await requireTournamentAccess(id));
    pass(await requireConfigPermission(authResult.permission));

    const existing = await db.reportLayout.findFirst({
      where: { id: layoutId, tournamentId: id },
    });
    if (!existing) {
      return NextResponse.json({ error: tc("notFound") }, { status: 404 });
    }

    await db.reportLayout.delete({ where: { id: layoutId } });
    await logAudit({
      tournamentId: id,
      actor: userActor(authResult.session),
      type: "REPORT_LAYOUT_UPDATED",
      entity: { type: "reportLayout", id: layoutId },
      before: { name: existing.name, isDefault: existing.isDefault, reportType: existing.reportType },
      meta: { deleted: true },
    });
    // 204 must not carry a body — the one legitimate raw Response here.
    return new Response(null, { status: 204 });
  },
);
