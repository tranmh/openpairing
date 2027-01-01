import { NextResponse } from "next/server";
import { authed, route } from "@/lib/api/route";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";

export const DELETE = route<{ templateId: string }>("DELETE /api/hall-templates/[templateId]", { ns: "common" }, async (_request, { templateId }) => {
  const { session } = authed(await requireAuth());
  await db.hallPlanTemplate.deleteMany({ where: { id: templateId, userId: session.user.id } });
  return NextResponse.json({ ok: true });
});
