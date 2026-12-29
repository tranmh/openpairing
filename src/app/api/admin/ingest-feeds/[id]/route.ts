import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { ingestFeedUpdateSchema } from "@/lib/validations/ingest-feed";
import { getTranslations } from "next-intl/server";
import { authed, parseBody, route } from "@/lib/api/route";

type Params = { id: string };

export const PATCH = route<Params>(
  "PATCH /api/admin/ingest-feeds/[id]",
  { ns: "apiError" },
  async (request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireSuperAdmin());

    const parsed = await parseBody(request, ingestFeedUpdateSchema, {
      ns: "apiError",
      key: "invalidData",
    });

    const existing = await db.ingestFeed.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    // Write only the fields the caller actually sent — never touch the rest.
    const data = Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => v !== undefined),
    ) as typeof parsed;

    const feed = await db.ingestFeed.update({ where: { id }, data });
    return NextResponse.json({ feed });
  },
);

export const DELETE = route<Params>(
  "DELETE /api/admin/ingest-feeds/[id]",
  { ns: "apiError" },
  async (_request, { id }) => {
    const tApi = await getTranslations("apiError");
    authed(await requireSuperAdmin());

    const existing = await db.ingestFeed.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: tApi("notFound") }, { status: 404 });
    }

    await db.ingestFeed.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  },
);
