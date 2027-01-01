import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { authed, parseBody, route } from "@/lib/api/route";
import { requireAuth } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { hallTemplateSchema } from "@/lib/hall/plan";

const list = (userId: string) => db.hallPlanTemplate.findMany({ where: { userId }, orderBy: { name: "asc" }, select: { id: true, name: true, layout: true } });

/** The hall plans the account keeps. */
export const GET = route("GET /api/hall-templates", { ns: "common" }, async () => {
  const { session } = authed(await requireAuth());
  return NextResponse.json({ templates: await list(session.user.id) });
});

/** Keeps a plan; the same name again replaces it. */
export const POST = route("POST /api/hall-templates", { ns: "common" }, async (request) => {
  const { session } = authed(await requireAuth());
  const body = await parseBody(request, hallTemplateSchema, { ns: "apiError", key: "invalidData" });
  const layout = body.layout as Prisma.InputJsonValue;
  await db.hallPlanTemplate.upsert({ where: { userId_name: { userId: session.user.id, name: body.name } }, create: { userId: session.user.id, name: body.name, layout }, update: { layout } });
  return NextResponse.json({ templates: await list(session.user.id) });
});
